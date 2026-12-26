-- Managers check in and out like employees. An admin decides on their corrections.

drop policy app_insert on public.work_sessions;
create policy app_insert on public.work_sessions for insert to app_user with check (
  user_id = (select app.uid()) and (select app.user_role()) in ('employee', 'manager'));
drop policy app_insert on public.correction_requests;
create policy app_insert on public.correction_requests for insert to app_user with check (
  user_id = (select app.uid()) and (select app.user_role()) in ('employee', 'manager')
  and (session_id is null or exists (
    select 1 from public.work_sessions s where s.id = session_id and s.user_id = (select app.uid()))));

create or replace function app.admin_correct_session(
  p_user uuid, p_session uuid, p_in timestamptz, p_out timestamptz, p_breaks jsonb, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'Give a reason for the correction' using errcode = 'check_violation';
  end if;
  if not (app.has_role(p_user, 'employee') or app.has_role(p_user, 'manager')) then
    raise exception 'Only employees and managers have attendance' using errcode = 'check_violation';
  end if;
  return app.apply_correction(p_user, p_session, p_in, p_out, coalesce(p_breaks, '[]'), p_reason, null);
end $$;

-- Who decided on a leave request, for people who may see that request.
create function app.leave_decider(p_request uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.name from public.leave_requests r join public.profiles p on p.user_id = r.decided_by
  where r.id = p_request and (app.is_admin() or r.user_id = app.uid() or app.manages_user(r.user_id))
$$;
alter function app.leave_decider(uuid) owner to app_definer;
revoke execute on function app.leave_decider(uuid) from public;
grant execute on function app.leave_decider(uuid) to app_user;

-- Runs often, so it only touches people whose accounts are not complete yet.
create or replace function app.ensure_leave_accounts() returns void
language plpgsql security definer set search_path = '' as $$
declare
  this_year integer := app.leave_year_of(app.today());
  r record;
begin
  -- The lock skips a profile that is deleted meanwhile.
  for r in
    select p.user_id, t.id as type_id
    from public.profiles p cross join public.leave_types t
    where p.role <> 'admin' and p.deactivated_at is null and t.archived_at is null and t.days_per_year is not null
      and (
        not exists (
          select 1 from public.leave_accounts a
          where a.user_id = p.user_id and a.leave_type_id = t.id and a.leave_year = this_year)
        or (t.carry_forward_max_days > 0
          and exists (
            select 1 from public.leave_accounts a
            where a.user_id = p.user_id and a.leave_type_id = t.id and a.leave_year = this_year - 1)
          and not exists (
            select 1 from public.leave_accounts a join public.leave_ledger l on l.account_id = a.id
            where a.user_id = p.user_id and a.leave_type_id = t.id and a.leave_year = this_year
              and l.kind = 'carry_forward')))
    order by p.user_id, t.id
    for key share of p
  loop
    perform app.ensure_leave_account(r.user_id, r.type_id, this_year);
  end loop;
end $$;

-- Reading: what a manager may see is looked up once per query instead of once per
-- row. The rules stay the same. Changes still use app.manages_team and app.manages_user.
create function app.managed_teams() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.team_id), '{}') from public.team_managers m
  where m.manager_id = app.uid() and app.user_role() = 'manager'
$$;
create function app.managed_users() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.user_id), '{}') from public.profiles p where p.team_id = any (app.managed_teams())
$$;
alter function app.managed_teams() owner to app_definer;
alter function app.managed_users() owner to app_definer;
revoke execute on function app.managed_teams(), app.managed_users() from public;
grant execute on function app.managed_teams(), app.managed_users() to app_user;

alter policy app_select on public.teams using (
  (select app.is_admin()) or id = (select app.my_team_id()) or id = any ((select app.managed_teams())::uuid[]));
alter policy app_select on public.profiles using (
  (select app.is_admin()) or user_id = (select app.uid()) or team_id = any ((select app.managed_teams())::uuid[]));
alter policy app_select on public.tasks using (
  (select app.is_admin()) or assignee_id = (select app.uid()) or team_id = any ((select app.managed_teams())::uuid[]));
do $$
declare t text;
begin
  foreach t in array array['auth_events', 'work_sessions', 'correction_requests', 'attendance_changes', 'leave_requests', 'leave_accounts'] loop
    execute format('alter policy app_select on public.%I using (
      (select app.is_admin()) or user_id = (select app.uid()) or user_id = any ((select app.managed_users())::uuid[]))', t);
  end loop;
end $$;
