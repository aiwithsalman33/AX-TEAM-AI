-- Leave days, balances and approval. Balances are the sum of an append-only ledger.

grant select on public.shift_settings, public.holidays, public.leave_types, public.leave_requests to app_definer;
create policy definer_select on public.shift_settings for select to app_definer using (true);
create policy definer_select on public.holidays for select to app_definer using (true);
create policy definer_select on public.leave_types for select to app_definer using (true);
create policy definer_select on public.leave_requests for select to app_definer using (true);
grant select, insert on public.leave_request_days to app_definer;
create policy definer_select on public.leave_request_days for select to app_definer using (true);
create policy definer_insert on public.leave_request_days for insert to app_definer with check (true);
grant select, insert, update, delete on public.leave_accounts to app_definer; -- update is needed for the row lock
create policy definer_select on public.leave_accounts for select to app_definer using (true);
create policy definer_insert on public.leave_accounts for insert to app_definer with check (true);
create policy definer_update on public.leave_accounts for update to app_definer using (true) with check (true);
create policy definer_delete on public.leave_accounts for delete to app_definer using (true);
grant select, insert, delete on public.leave_ledger to app_definer;
create policy definer_select on public.leave_ledger for select to app_definer using (true);
create policy definer_insert on public.leave_ledger for insert to app_definer with check (true);
create policy definer_delete on public.leave_ledger for delete to app_definer using (true);

-- A leave year is named after the calendar year in which it starts.
create function app.leave_year_of(d date) returns integer
language sql stable security definer set search_path = '' as $$
  select extract(year from d)::int - case when extract(month from d) < s.leave_year_start_month then 1 else 0 end
  from public.company_settings s
$$;

create function app.leave_year_start(y integer) returns date
language sql stable security definer set search_path = '' as $$
  select make_date(y, s.leave_year_start_month, 1) from public.company_settings s
$$;

-- Working days in a range: weekly offs and holidays are not counted.
create function app.leave_days(p_start date, p_end date, p_part public.day_part)
returns table (day date, amount numeric, leave_year integer)
language sql stable security definer set search_path = '' as $$
  select d::date, case when p_part = 'full' then 1 else 0.5 end, app.leave_year_of(d::date)
  from generate_series(p_start::timestamp, least(p_end, p_start + 366)::timestamp, interval '1 day') d
  where not exists (select 1 from public.holidays h where h.date = d::date)
    and extract(isodow from d)::smallint <> all (coalesce((
      select s.weekly_off_days from public.shift_settings s
      where s.effective_from <= d::date order by s.effective_from desc limit 1), '{}'))
  order by 1
$$;

-- Days for a year, pro-rated from the joining month and rounded to half days.
create function app.leave_entitlement(p_user uuid, p_days numeric, p_year integer) returns numeric
language sql stable security definer set search_path = '' as $$
  with x as (
    select s.prorate_by_joining_date as prorate, app.leave_year_start(p_year) as starts, p.joining_date as joined
    from public.company_settings s, public.profiles p where p.user_id = p_user
  ), m as (
    select prorate, 12 - greatest(0, (extract(year from joined)::int - extract(year from starts)::int) * 12
             + extract(month from joined)::int - extract(month from starts)::int) as months from x
  )
  select case when months <= 0 then 0 when prorate then round(p_days * months / 12 * 2) / 2 else p_days end from m
$$;

create function app.leave_balance(p_account uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount), 0) from public.leave_ledger l where l.account_id = p_account
$$;

-- Creates the account with its yearly credit, and carries days forward once
-- the leave year has begun. Returns null for a type without a limit.
create function app.ensure_leave_account(p_user uuid, p_type uuid, p_year integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.leave_types;
  account uuid;
  previous uuid;
begin
  select * into t from public.leave_types where id = p_type;
  if t.days_per_year is null then
    return null;
  end if;
  insert into public.leave_accounts (user_id, leave_type_id, leave_year) values (p_user, p_type, p_year)
    on conflict do nothing returning id into account;
  if account is not null then
    insert into public.leave_ledger (account_id, kind, amount)
    values (account, 'annual_credit', app.leave_entitlement(p_user, t.days_per_year, p_year));
  else
    select id into account from public.leave_accounts
      where user_id = p_user and leave_type_id = p_type and leave_year = p_year;
  end if;
  if t.carry_forward_max_days > 0 and app.today() >= app.leave_year_start(p_year) then
    select id into previous from public.leave_accounts
      where user_id = p_user and leave_type_id = p_type and leave_year = p_year - 1;
    if previous is not null and not exists (
      select 1 from public.leave_ledger where account_id = account and kind = 'carry_forward') then
      insert into public.leave_ledger (account_id, kind, amount)
      values (account, 'carry_forward', least(t.carry_forward_max_days, greatest(0, app.leave_balance(previous))))
      on conflict do nothing;
    end if;
  end if;
  return account;
end $$;

create function app.ensure_leave_accounts() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.ensure_leave_account(p.user_id, t.id, app.leave_year_of(app.today()))
  from public.profiles p cross join public.leave_types t
  where p.role <> 'admin' and p.deactivated_at is null and t.archived_at is null and t.days_per_year is not null
  order by p.user_id, t.id;
end $$;

create function app.run_maintenance() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.flag_stale_sessions();
  perform app.ensure_leave_accounts();
end $$;

create function app.open_accounts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.ensure_leave_accounts();
  return null;
end $$;
create trigger open_accounts after insert or update of role, deactivated_at on public.profiles
  for each statement execute function app.open_accounts();
create trigger open_accounts after insert or update on public.leave_types
  for each statement execute function app.open_accounts();

-- A new yearly allowance adjusts accounts that are already open.
create function app.adjust_for_policy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.leave_ledger (account_id, kind, amount, note, created_by)
  select a.id, 'adjustment', diff.amount, 'Policy changed', app.uid()
  from public.leave_accounts a
  cross join lateral (select app.leave_entitlement(a.user_id, new.days_per_year, a.leave_year)
                           - app.leave_entitlement(a.user_id, old.days_per_year, a.leave_year) as amount) diff
  where a.leave_type_id = new.id and a.leave_year >= app.leave_year_of(app.today()) and diff.amount <> 0;
  return null;
end $$;
create trigger adjust_accounts after update of days_per_year on public.leave_types
  for each row when (old.days_per_year is not null and new.days_per_year is not null
                     and old.days_per_year <> new.days_per_year)
  execute function app.adjust_for_policy();

-- The leave year and pro-rating can change until leave has been used.
create function app.reset_accounts_on_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.leave_request_days)
     or exists (select 1 from public.leave_ledger where kind not in ('annual_credit', 'carry_forward')) then
    raise exception 'The leave year and pro-rating cannot change once leave has been requested or adjusted'
      using errcode = 'check_violation';
  end if;
  delete from public.leave_ledger;
  delete from public.leave_accounts;
  perform app.ensure_leave_accounts();
  return null;
end $$;
create trigger reset_accounts after update on public.company_settings
  for each row when (old.leave_year_start_month <> new.leave_year_start_month
                     or old.prorate_by_joining_date <> new.prorate_by_joining_date)
  execute function app.reset_accounts_on_settings();

create function app.adjust_leave_balance(p_user uuid, p_type uuid, p_year integer, p_amount numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  account uuid;
begin
  perform app.require_admin();
  if btrim(coalesce(p_note, '')) = '' then
    raise exception 'Give a reason for the adjustment' using errcode = 'check_violation';
  end if;
  account := app.ensure_leave_account(p_user, p_type, p_year);
  if account is null then
    raise exception 'This leave type has no balance' using errcode = 'check_violation';
  end if;
  perform 1 from public.leave_accounts where id = account for update;
  if app.leave_balance(account) + p_amount < 0 then
    raise exception 'The balance cannot go below zero' using errcode = 'check_violation';
  end if;
  insert into public.leave_ledger (account_id, kind, amount, note, created_by)
  values (account, 'adjustment', p_amount, p_note, app.uid());
end $$;
create trigger audit after insert on public.leave_ledger
  for each row when (new.kind = 'adjustment') execute function app.write_audit();

-- Checks a new request and records the exact days it charges.
create function app.validate_leave_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t public.leave_types;
  total numeric;
  y record;
  account uuid;
  requested numeric;
begin
  if session_user <> 'app_user' then
    return null; -- imports and test fixtures
  end if;
  select * into t from public.leave_types where id = new.leave_type_id;
  if t.archived_at is not null then
    raise exception 'This leave type is no longer available' using errcode = 'check_violation';
  end if;
  if new.end_date - new.start_date > 365 then
    raise exception 'A request cannot be longer than one year' using errcode = 'check_violation';
  end if;
  if new.start_date < app.today() + t.notice_days then
    raise exception '% leave needs % day(s) of notice', t.name, t.notice_days using errcode = 'check_violation';
  end if;
  if new.start_date < (select p.joining_date from public.profiles p where p.user_id = new.user_id) then
    raise exception 'Leave cannot start before the joining date' using errcode = 'check_violation';
  end if;
  insert into public.leave_request_days (leave_request_id, date, amount, leave_year)
  select new.id, d.day, d.amount, d.leave_year from app.leave_days(new.start_date, new.end_date, new.day_part) d;
  select sum(d.amount) into total from public.leave_request_days d where d.leave_request_id = new.id;
  if total is null then
    raise exception 'These dates are all weekly offs or holidays' using errcode = 'check_violation';
  end if;
  if t.certificate_after_days is not null and total > t.certificate_after_days and new.certificate_url is null then
    raise exception '% leave of more than % days needs a medical certificate link', t.name, trim_scale(t.certificate_after_days)
      using errcode = 'check_violation';
  end if;
  if t.days_per_year is not null then
    for y in select d.leave_year from public.leave_request_days d where d.leave_request_id = new.id
             group by 1 order by 1 loop
      account := app.ensure_leave_account(new.user_id, new.leave_type_id, y.leave_year);
      -- Includes this request and any other that is still pending.
      select sum(d.amount) into requested from public.leave_request_days d
        join public.leave_requests r on r.id = d.leave_request_id
        where r.user_id = new.user_id and r.leave_type_id = new.leave_type_id
          and r.status = 'pending' and d.leave_year = y.leave_year;
      if requested > app.leave_balance(account) then
        raise exception 'Not enough % balance. Use Loss of pay for the remaining days', t.name using errcode = 'check_violation';
      end if;
    end loop;
  end if;
  return null;
end $$;
create trigger validate after insert on public.leave_requests
  for each row execute function app.validate_leave_request();

-- Debits on approval and restores on cancellation. Locking the account means
-- two approvals at once cannot overdraw it.
create function app.post_leave_to_ledger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  y record;
  account uuid;
begin
  if new.status = 'approved' then
    for y in select d.leave_year, sum(d.amount) as amount from public.leave_request_days d
             where d.leave_request_id = new.id group by 1 order by 1 loop
      account := app.ensure_leave_account(new.user_id, new.leave_type_id, y.leave_year);
      continue when account is null;
      perform 1 from public.leave_accounts where id = account for update;
      if app.leave_balance(account) < y.amount then
        raise exception 'The leave balance is too low to approve this request' using errcode = 'check_violation';
      end if;
      insert into public.leave_ledger (account_id, kind, amount, leave_request_id, created_by)
      values (account, 'leave_debit', -y.amount, new.id, app.uid());
    end loop;
  else
    insert into public.leave_ledger (account_id, kind, amount, leave_request_id, created_by)
    select l.account_id, 'leave_reversal', -sum(l.amount), new.id, app.uid()
    from public.leave_ledger l where l.leave_request_id = new.id
    group by l.account_id having sum(l.amount) <> 0;
  end if;
  return null;
end $$;
create trigger post_to_ledger after update of status on public.leave_requests
  for each row when (old.status <> new.status and 'approved' in (old.status, new.status))
  execute function app.post_leave_to_ledger();

create function app.has_active_manager(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    join public.team_managers m on m.team_id = p.team_id
    join public.profiles mp on mp.user_id = m.manager_id
    where p.user_id = p_user and mp.deactivated_at is null)
$$;

-- When a manager is responsible, an admin decision is an override with a reason.
create function app.guard_admin_decision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_app_call() and app.is_admin() and new.status <> old.status and not new.is_override
     and app.has_active_manager(old.user_id) then
    raise exception 'The team manager decides this request. Use override and give a reason' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard_admin before update on public.leave_requests
  for each row execute function app.guard_admin_decision();

do $$
declare f regprocedure;
begin
  for f in select p.oid from pg_proc p join pg_roles r on r.oid = p.proowner
           where p.pronamespace = 'app'::regnamespace and p.prosecdef and r.rolname <> 'app_definer' loop
    execute format('alter function %s owner to app_definer', f);
  end loop;
end $$;
revoke execute on all functions in schema app from public;
grant execute on function app.leave_year_of(date), app.leave_days(date, date, public.day_part),
  app.has_active_manager(uuid), app.run_maintenance(), app.ensure_leave_accounts(),
  app.adjust_leave_balance(uuid, uuid, integer, numeric, text) to app_user;

select app.ensure_leave_accounts();
