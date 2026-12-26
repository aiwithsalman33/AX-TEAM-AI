-- Check-out, forgotten check-outs and corrections.

grant select, insert, update on public.work_sessions to app_definer;
create policy definer_select on public.work_sessions for select to app_definer using (true);
create policy definer_insert on public.work_sessions for insert to app_definer with check (true);
create policy definer_update on public.work_sessions for update to app_definer using (true) with check (true);
grant select, insert, update, delete on public.breaks to app_definer;
create policy definer_select on public.breaks for select to app_definer using (true);
create policy definer_insert on public.breaks for insert to app_definer with check (true);
create policy definer_update on public.breaks for update to app_definer using (true) with check (true);
create policy definer_delete on public.breaks for delete to app_definer using (true);
grant insert on public.attendance_changes to app_definer;
create policy definer_insert on public.attendance_changes for insert to app_definer with check (true);

-- Checking out during a break closes the break at the same moment.
create function app.close_break_on_check_out() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.breaks b set end_at = new.check_out_at where b.session_id = new.id and b.end_at is null;
  return null;
end $$;
create trigger close_break after update of check_out_at on public.work_sessions
  for each row when (old.check_out_at is null and new.check_out_at is not null and old.flagged_at is null)
  execute function app.close_break_on_check_out();

-- Flags sessions left open too long. No check-out time is invented.
create function app.flag_stale_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update public.work_sessions w set flagged_at = now()
  from public.company_settings s
  where w.check_out_at is null and w.flagged_at is null
    and w.check_in_at < now() - make_interval(hours => s.open_session_limit_hours);
  get diagnostics n = row_count;
  return n;
end $$;

create function app.session_json(p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'checkInAt', w.check_in_at, 'checkOutAt', w.check_out_at, 'flaggedAt', w.flagged_at,
    'breaks', coalesce((
      select jsonb_agg(jsonb_build_object('startAt', b.start_at, 'endAt', b.end_at) order by b.start_at)
      from public.breaks b where b.session_id = w.id), '[]'))
  from public.work_sessions w where w.id = p_session
$$;

create function app.check_correction(p_user uuid, p_session uuid, p_in timestamptz, p_out timestamptz, p_breaks jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  previous_end timestamptz := p_in;
begin
  if p_in is null or p_out is null or p_out <= p_in then
    raise exception 'Check-out must be after check-in' using errcode = 'check_violation';
  end if;
  if p_out > clock_timestamp() then
    raise exception 'Times cannot be in the future' using errcode = 'check_violation';
  end if;
  if p_out - p_in > interval '24 hours' then
    raise exception 'A session cannot be longer than 24 hours' using errcode = 'check_violation';
  end if;
  for b in select (x ->> 'startAt')::timestamptz as s, (x ->> 'endAt')::timestamptz as e
           from jsonb_array_elements(p_breaks) x order by 1 loop
    if b.s is null or b.e is null or b.e <= b.s or b.s < previous_end or b.e > p_out then
      raise exception 'Breaks must be inside the session and must not overlap' using errcode = 'check_violation';
    end if;
    previous_end := b.e;
  end loop;
  if exists (
    select 1 from public.work_sessions w
    where w.user_id = p_user and w.id is distinct from p_session
      and case when w.flagged_at is not null and w.check_out_at is null
               then w.check_in_at >= p_in and w.check_in_at < p_out
               else w.check_in_at < p_out and coalesce(w.check_out_at, 'infinity') > p_in end) then
    raise exception 'These times overlap another session' using errcode = 'check_violation';
  end if;
end $$;

-- The only way recorded times change. Always keeps the old and new values.
create function app.apply_correction(
  p_user uuid, p_session uuid, p_in timestamptz, p_out timestamptz, p_breaks jsonb, p_reason text, p_request uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  old_value jsonb;
  target uuid := p_session;
  day date := (p_in at time zone (select s.timezone from public.company_settings s))::date;
begin
  perform pg_advisory_xact_lock(hashtext('app.attendance'), hashtext(p_user::text));
  perform app.check_correction(p_user, p_session, p_in, p_out, p_breaks);
  if target is null then
    insert into public.work_sessions (user_id, work_date, check_in_at, check_out_at)
    values (p_user, day, p_in, p_out) returning id into target;
  else
    perform 1 from public.work_sessions w where w.id = target and w.user_id = p_user for update;
    if not found then
      raise exception 'Session not found' using errcode = 'check_violation';
    end if;
    old_value := app.session_json(target);
    delete from public.breaks b where b.session_id = target;
    update public.work_sessions set work_date = day, check_in_at = p_in, check_out_at = p_out, flagged_at = null
      where id = target;
  end if;
  insert into public.breaks (session_id, start_at, end_at)
  select target, (x ->> 'startAt')::timestamptz, (x ->> 'endAt')::timestamptz from jsonb_array_elements(p_breaks) x;
  insert into public.attendance_changes (user_id, session_id, correction_request_id, old_value, new_value, reason, changed_by)
  values (p_user, target, p_request, old_value, app.session_json(target), p_reason, app.uid());
  return target;
end $$;

create function app.admin_correct_session(
  p_user uuid, p_session uuid, p_in timestamptz, p_out timestamptz, p_breaks jsonb, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'Give a reason for the correction' using errcode = 'check_violation';
  end if;
  if not app.has_role(p_user, 'employee') then
    raise exception 'Only employees have attendance' using errcode = 'check_violation';
  end if;
  return app.apply_correction(p_user, p_session, p_in, p_out, coalesce(p_breaks, '[]'), p_reason, null);
end $$;

create function app.validate_correction_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> 'app_user' then
    return new;
  end if;
  new.proposed_breaks := coalesce(new.proposed_breaks, '[]');
  new.work_date := (new.proposed_check_in_at at time zone (select s.timezone from public.company_settings s))::date;
  if exists (select 1 from public.work_sessions w
             where w.id = new.session_id and w.check_out_at is null and w.flagged_at is null) then
    raise exception 'Check out before asking for a correction' using errcode = 'check_violation';
  end if;
  perform app.check_correction(new.user_id, new.session_id, new.proposed_check_in_at, new.proposed_check_out_at, new.proposed_breaks);
  return new;
end $$;
create trigger validate before insert on public.correction_requests
  for each row execute function app.validate_correction_request();

create function app.apply_approved_correction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.apply_correction(new.user_id, new.session_id, new.proposed_check_in_at, new.proposed_check_out_at,
                               coalesce(new.proposed_breaks, '[]'), new.reason, new.id);
  return null;
end $$;
create trigger apply_approved after update of status on public.correction_requests
  for each row when (new.status = 'approved' and old.status = 'pending')
  execute function app.apply_approved_correction();

do $$
declare f regprocedure;
begin
  for f in select p.oid from pg_proc p join pg_roles r on r.oid = p.proowner
           where p.pronamespace = 'app'::regnamespace and p.prosecdef and r.rolname <> 'app_definer' loop
    execute format('alter function %s owner to app_definer', f);
  end loop;
end $$;
revoke execute on all functions in schema app from public;
grant execute on function
  app.flag_stale_sessions(),
  app.admin_correct_session(uuid, uuid, timestamptz, timestamptz, jsonb, text) to app_user;
