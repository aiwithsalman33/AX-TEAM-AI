-- Row-level security, grants and guard triggers.
--
-- app_user     the web app; every query is filtered by the policies below
-- app_auth     Better Auth; reaches the auth schema and a few profile columns
-- app_definer  owns the helper functions; cannot log in; has its own narrow policies
--
-- The app sets app.user_id for each transaction. Role and team are always read
-- from the database, never from the client.

create extension if not exists btree_gist with schema public;

create schema app;
alter default privileges revoke execute on functions from public;

grant usage on schema public, app to app_user, app_auth, app_definer;
grant usage on schema auth to app_auth, app_definer;
grant create on schema app to app_definer;

-- ---------------------------------------------------------------------------
-- Identity helpers
-- ---------------------------------------------------------------------------

-- The current user, or null when none is set or the account is deactivated.
create function app.uid() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.user_id from public.profiles p
  where p.user_id = nullif(current_setting('app.user_id', true), '')::uuid
    and p.deactivated_at is null
$$;

create function app.user_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.user_id = app.uid()
$$;

create function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.user_role() = 'admin', false)
$$;

create function app.my_team_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.team_id from public.profiles p where p.user_id = app.uid()
$$;

create function app.manages_team(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.user_role() = 'manager', false) and exists (
    select 1 from public.team_managers m
    where m.team_id = target and m.manager_id = app.uid())
$$;

create function app.manages_user(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = target and app.manages_team(p.team_id))
$$;

create function app.is_team_member(target uuid, team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = target and p.team_id = team and p.deactivated_at is null)
$$;

create function app.has_role(target uuid, wanted public.user_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.user_id = target and p.role = wanted)
$$;

create function app.today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone s.timezone)::date from public.company_settings s
$$;

-- Guard triggers apply to the app, not to migrations or definer functions.
create function app.is_app_call() returns boolean
language sql stable as $$ select current_user = 'app_user' $$;

-- ---------------------------------------------------------------------------
-- Constraint that Drizzle cannot express: no overlapping leave. A full day is
-- 00:00-24:00 and a half day is 12 hours, so two different halves do not clash.
-- ---------------------------------------------------------------------------

alter table public.leave_requests add constraint leave_requests_no_overlap
  exclude using gist (
    user_id with =,
    tsrange(
      start_date + case when day_part = 'second_half' then interval '12 hours' else interval '0' end,
      end_date + case when day_part = 'first_half' then interval '12 hours' else interval '24 hours' end
    ) with &&
  ) where (status in ('pending', 'approved'));

-- ---------------------------------------------------------------------------
-- Guard triggers: rules about columns and transitions, which policies on rows
-- cannot express.
-- ---------------------------------------------------------------------------

create function app.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_app_call() and not app.is_admin()
     and (to_jsonb(new) - array['name', 'phone']) is distinct from (to_jsonb(old) - array['name', 'phone']) then
    raise exception 'Only an admin can change this profile field' using errcode = '42501';
  end if;

  if old.role = 'admin' and old.deactivated_at is null
     and (new.role <> 'admin' or new.deactivated_at is not null) then
    perform pg_advisory_xact_lock(hashtext('app.last_admin'));
    if not exists (
      select 1 from public.profiles p
      where p.role = 'admin' and p.deactivated_at is null and p.user_id <> old.user_id) then
      raise exception 'The last active admin cannot be removed' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger guard before update on public.profiles
  for each row execute function app.guard_profile();

create function app.after_profile_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.deactivated_at is not null and old.deactivated_at is null then
    delete from auth.session s where s.user_id = new.user_id;
  end if;
  if old.role = 'manager' and new.role <> 'manager' then
    delete from public.team_managers m where m.manager_id = new.user_id;
  end if;
  return null;
end $$;
create trigger after_change after update on public.profiles
  for each row execute function app.after_profile_change();

create function app.sync_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set email = new.email where p.user_id = new.id;
  return null;
end $$;
create trigger sync_email after update of email on auth."user"
  for each row when (new.email is distinct from old.email) execute function app.sync_email();

create function app.guard_team_manager() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not app.has_role(new.manager_id, 'manager') then
    raise exception 'Only a manager can be assigned to manage a team' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard before insert on public.team_managers
  for each row execute function app.guard_team_manager();

create function app.guard_company_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone; -- raises an error for an unknown timezone
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update on public.company_settings
  for each row execute function app.guard_company_settings();

-- Attendance: the database clock decides, whatever the app sends.
create function app.guard_work_session() returns trigger
language plpgsql set search_path = '' as $$
declare
  t timestamptz := clock_timestamp();
begin
  if not app.is_app_call() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.check_in_at := t;
    new.work_date := (t at time zone (select s.timezone from public.company_settings s))::date;
    new.check_out_at := null;
    new.flagged_at := null;
    new.created_at := t;
    return new;
  end if;
  if old.check_out_at is not null or old.flagged_at is not null then
    raise exception 'This session is closed; request a correction' using errcode = 'check_violation';
  end if;
  if new.check_out_at is null
     or (to_jsonb(new) - 'check_out_at') is distinct from (to_jsonb(old) - 'check_out_at') then
    raise exception 'Only check-out can be recorded here' using errcode = '42501';
  end if;
  new.check_out_at := t;
  return new;
end $$;
create trigger guard before insert or update on public.work_sessions
  for each row execute function app.guard_work_session();

create function app.guard_break() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not app.is_app_call() then
    return new;
  end if;
  -- Locks the session so a break cannot start while it is being closed.
  perform 1 from public.work_sessions s
    where s.id = new.session_id and s.check_out_at is null and s.flagged_at is null
    for update;
  if not found then
    raise exception 'There is no open session' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    new.start_at := clock_timestamp();
    new.end_at := null;
    return new;
  end if;
  if old.end_at is not null then
    raise exception 'This break has already ended' using errcode = 'check_violation';
  end if;
  if new.end_at is null or (to_jsonb(new) - 'end_at') is distinct from (to_jsonb(old) - 'end_at') then
    raise exception 'Only the end of the break can be recorded here' using errcode = '42501';
  end if;
  new.end_at := clock_timestamp();
  return new;
end $$;
create trigger guard before insert or update on public.breaks
  for each row execute function app.guard_break();

create function app.guard_correction_request() returns trigger
language plpgsql set search_path = '' as $$
declare
  mutable constant text[] := array['status', 'decided_by', 'decided_at', 'decision_note'];
begin
  if not app.is_app_call() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    new.created_at := now();
    return new;
  end if;
  if (to_jsonb(new) - mutable) is distinct from (to_jsonb(old) - mutable) then
    raise exception 'A submitted request cannot be edited' using errcode = '42501';
  end if;
  if old.status <> 'pending' then
    raise exception 'This request has already been decided' using errcode = 'check_violation';
  end if;
  if old.user_id = app.uid() then
    if new.status <> 'cancelled' then
      raise exception 'You cannot decide your own request' using errcode = '42501';
    end if;
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
  else
    if new.status not in ('approved', 'rejected') then
      raise exception 'A request can only be approved or rejected' using errcode = '42501';
    end if;
    new.decided_by := app.uid();
    new.decided_at := now();
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.correction_requests
  for each row execute function app.guard_correction_request();

create function app.guard_leave_request() returns trigger
language plpgsql set search_path = '' as $$
declare
  mutable constant text[] := array[
    'status', 'decided_by', 'decided_at', 'decision_note', 'is_override', 'cancellation_requested_at'];
begin
  if not app.is_app_call() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    new.is_override := false;
    new.cancellation_requested_at := null;
    new.created_at := now();
    return new;
  end if;
  if (to_jsonb(new) - mutable) is distinct from (to_jsonb(old) - mutable) then
    raise exception 'A submitted request cannot be edited' using errcode = '42501';
  end if;

  if old.user_id = app.uid() then
    -- Own request: cancel while pending, or ask to cancel once approved.
    if (new.decided_by, new.decided_at, new.decision_note, new.is_override)
       is distinct from (old.decided_by, old.decided_at, old.decision_note, old.is_override) then
      raise exception 'You cannot decide your own request' using errcode = '42501';
    end if;
    if old.status = 'pending' and new.status = 'cancelled' then
      new.cancellation_requested_at := null;
    elsif old.status = 'approved' and new.status = 'approved'
          and old.cancellation_requested_at is null and new.cancellation_requested_at is not null then
      new.cancellation_requested_at := now();
    else
      raise exception 'You cannot make this change to your own request' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.is_override and not app.is_admin() then
    raise exception 'Only an admin can override a decision' using errcode = '42501';
  end if;
  if new.is_override and new.status <> 'pending' and new.status <> old.status then
    null; -- the reason is required by a check constraint
  elsif old.status = 'pending' and new.status in ('approved', 'rejected') then
    null;
  elsif old.status = 'approved' and old.cancellation_requested_at is not null
        and (new.status = 'cancelled' or (new.status = 'approved' and new.cancellation_requested_at is null)) then
    null; -- cancellation accepted or declined
  else
    raise exception 'This change of status is not allowed' using errcode = 'check_violation';
  end if;
  new.cancellation_requested_at := null;
  new.decided_by := app.uid();
  new.decided_at := now();
  return new;
end $$;
create trigger guard before insert or update on public.leave_requests
  for each row execute function app.guard_leave_request();

create function app.guard_task() returns trigger
language plpgsql set search_path = '' as $$
declare
  can_manage boolean;
begin
  if app.is_app_call() then
    if tg_op = 'INSERT' then
      new.created_by := app.uid();
      new.created_at := now();
      new.status := 'todo';
    else
      can_manage := app.is_admin() or app.manages_team(old.team_id);
      if (new.id, new.created_by, new.created_at) is distinct from (old.id, old.created_by, old.created_at) then
        raise exception 'This field cannot be changed' using errcode = '42501';
      end if;
      if not can_manage and (to_jsonb(new) - array['status', 'updated_at'])
                            is distinct from (to_jsonb(old) - array['status', 'updated_at']) then
        raise exception 'You can only change the status of this task' using errcode = '42501';
      end if;
      if new.status is distinct from old.status then
        if old.status = 'todo' and new.status = 'completed' then
          raise exception 'Start the task before completing it' using errcode = 'check_violation';
        end if;
        if new.status < old.status and not can_manage then
          raise exception 'Only a manager or admin can move a task back' using errcode = '42501';
        end if;
      end if;
    end if;
    new.updated_at := now();
  end if;

  if new.assignee_id is not null
     and (tg_op = 'INSERT' or (new.assignee_id, new.team_id) is distinct from (old.assignee_id, old.team_id))
     and not app.is_team_member(new.assignee_id, new.team_id) then
    raise exception 'The assignee must be an active member of the team' using errcode = 'check_violation';
  end if;
  if new.status = 'completed' and new.type = 'video_edit'
     and not exists (select 1 from public.task_links l where l.task_id = new.id) then
    raise exception 'A video edit task needs a Drive link before it is completed' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.tasks
  for each row execute function app.guard_task();

create function app.guard_task_link_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Locks the task so it cannot be completed while its last link is removed.
  perform 1 from public.tasks t
    where t.id = old.task_id and t.type = 'video_edit' and t.status = 'completed' for update;
  if found and not exists (
    select 1 from public.task_links l where l.task_id = old.task_id and l.id <> old.id) then
    raise exception 'A completed video edit task must keep a Drive link' using errcode = 'check_violation';
  end if;
  return old;
end $$;
create trigger guard before delete on public.task_links
  for each row execute function app.guard_task_link_delete();

create function app.record_task_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_status_history (task_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, app.uid());
  elsif new.status is distinct from old.status then
    insert into public.task_status_history (task_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, app.uid());
  end if;
  return null;
end $$;
create trigger record_status after insert or update on public.tasks
  for each row execute function app.record_task_status();

-- ---------------------------------------------------------------------------
-- Audit log: every change by an admin, a manager or the system.
-- ---------------------------------------------------------------------------

create function app.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  after_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  row_data jsonb := coalesce(after_row, before_row);
begin
  if app.user_role() = 'employee' or before_row is not distinct from after_row then
    return null;
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values (app.uid(), lower(tg_op), tg_table_name,
          coalesce(row_data ->> 'id', row_data ->> 'user_id', row_data ->> 'team_id'),
          before_row, after_row);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'departments', 'teams', 'profiles', 'team_managers', 'company_settings', 'shift_settings', 'holidays',
    'work_sessions', 'correction_requests', 'leave_types', 'leave_requests', 'tasks', 'task_links'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function app.write_audit()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Function ownership and access
-- ---------------------------------------------------------------------------

do $$
declare f regprocedure;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosecdef loop
    execute format('alter function %s owner to app_definer', f);
  end loop;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function
  app.uid(), app.user_role(), app.is_admin(), app.my_team_id(), app.manages_team(uuid), app.manages_user(uuid),
  app.is_team_member(uuid, uuid), app.has_role(uuid, public.user_role), app.today(), app.is_app_call()
  to app_user, app_auth, app_definer, app_migrator;

-- ---------------------------------------------------------------------------
-- Enable and force row-level security on every table
-- ---------------------------------------------------------------------------

do $$
declare t regclass;
begin
  for t in select c.oid from pg_class c
           where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace) loop
    execute format('alter table %s enable row level security', t);
    execute format('alter table %s force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- app_definer: only what its functions need
-- ---------------------------------------------------------------------------

grant select, update on public.profiles to app_definer;
create policy definer_select on public.profiles for select to app_definer using (true);
create policy definer_update on public.profiles for update to app_definer using (true) with check (true);
grant select, delete on public.team_managers to app_definer;
create policy definer_select on public.team_managers for select to app_definer using (true);
create policy definer_delete on public.team_managers for delete to app_definer using (true);
grant select on public.company_settings, public.task_links to app_definer;
create policy definer_select on public.company_settings for select to app_definer using (true);
create policy definer_select on public.task_links for select to app_definer using (true);
grant select, update on public.tasks to app_definer; -- update is needed for the row lock
create policy definer_select on public.tasks for select to app_definer using (true);
create policy definer_update on public.tasks for update to app_definer using (true) with check (true);
grant insert on public.audit_log, public.task_status_history to app_definer;
create policy definer_insert on public.audit_log for insert to app_definer with check (true);
create policy definer_insert on public.task_status_history for insert to app_definer with check (true);
grant select, delete on auth.session to app_definer;
create policy definer_select on auth.session for select to app_definer using (true);
create policy definer_delete on auth.session for delete to app_definer using (true);

-- ---------------------------------------------------------------------------
-- app_auth: login works without weakening any business policy
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['user', 'session', 'account', 'verification', 'rate_limit'] loop
    execute format('grant select, insert, update on auth.%I to app_auth', t);
    execute format('create policy auth_select on auth.%I for select to app_auth using (true)', t);
    execute format('create policy auth_insert on auth.%I for insert to app_auth with check (true)', t);
    execute format('create policy auth_update on auth.%I for update to app_auth using (true) with check (true)', t);
    if t = 'user' then -- users are deactivated, never deleted
      execute format('create policy auth_delete on auth.%I for delete to app_auth using (false)', t);
    else
      execute format('grant delete on auth.%I to app_auth', t);
      execute format('create policy auth_delete on auth.%I for delete to app_auth using (true)', t);
    end if;
  end loop;
end $$;

grant select (user_id, role, must_change_password, deactivated_at), update (must_change_password)
  on public.profiles to app_auth;
create policy auth_select on public.profiles for select to app_auth using (true);
create policy auth_update on public.profiles for update to app_auth using (true) with check (true);
grant insert on public.auth_events to app_auth;
create policy auth_insert on public.auth_events for insert to app_auth with check (true);

-- ---------------------------------------------------------------------------
-- app_user: people
-- ---------------------------------------------------------------------------

grant select, insert, update on public.departments, public.teams, public.profiles to app_user;
grant select, insert, delete on public.team_managers to app_user;
grant select on public.auth_events to app_user;

create policy app_select on public.departments for select to app_user using (
  (select app.is_admin()) or exists (select 1 from public.teams t where t.department_id = departments.id));
create policy app_insert on public.departments for insert to app_user with check ((select app.is_admin()));
create policy app_update on public.departments for update to app_user
  using ((select app.is_admin())) with check ((select app.is_admin()));

create policy app_select on public.teams for select to app_user using (
  (select app.is_admin()) or id = (select app.my_team_id()) or app.manages_team(id));
create policy app_insert on public.teams for insert to app_user with check ((select app.is_admin()));
create policy app_update on public.teams for update to app_user
  using ((select app.is_admin())) with check ((select app.is_admin()));

create policy app_select on public.profiles for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_team(team_id));
create policy app_insert on public.profiles for insert to app_user with check ((select app.is_admin()));
create policy app_update on public.profiles for update to app_user
  using ((select app.is_admin()) or user_id = (select app.uid()))
  with check ((select app.is_admin()) or user_id = (select app.uid()));

create policy app_select on public.team_managers for select to app_user using (
  (select app.is_admin()) or manager_id = (select app.uid()));
create policy app_insert on public.team_managers for insert to app_user with check ((select app.is_admin()));
create policy app_delete on public.team_managers for delete to app_user using ((select app.is_admin()));

create policy app_select on public.auth_events for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));

-- ---------------------------------------------------------------------------
-- app_user: settings, readable by every active user and changed by admins
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['company_settings', 'shift_settings', 'holidays', 'leave_types'] loop
    execute format('grant select, update on public.%I to app_user', t);
    execute format('create policy app_select on public.%I for select to app_user using ((select app.uid()) is not null)', t);
    execute format('create policy app_update on public.%I for update to app_user
                    using ((select app.is_admin())) with check ((select app.is_admin()))', t);
    if t <> 'company_settings' then
      execute format('grant insert on public.%I to app_user', t);
      execute format('create policy app_insert on public.%I for insert to app_user with check ((select app.is_admin()))', t);
    end if;
  end loop;
end $$;

grant delete on public.holidays, public.shift_settings to app_user;
create policy app_delete on public.holidays for delete to app_user using ((select app.is_admin()));
-- A shift that has already applied is history and stays.
create policy app_delete on public.shift_settings for delete to app_user using (
  (select app.is_admin()) and effective_from > (select app.today()));

-- ---------------------------------------------------------------------------
-- app_user: attendance
-- ---------------------------------------------------------------------------

grant select, insert, update on public.work_sessions, public.breaks, public.correction_requests to app_user;
grant select on public.attendance_changes to app_user;

create policy app_select on public.work_sessions for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));
create policy app_insert on public.work_sessions for insert to app_user with check (
  user_id = (select app.uid()) and (select app.user_role()) = 'employee');
create policy app_update on public.work_sessions for update to app_user
  using (user_id = (select app.uid())) with check (user_id = (select app.uid()));

create policy app_select on public.breaks for select to app_user using (
  exists (select 1 from public.work_sessions s where s.id = session_id));
create policy app_insert on public.breaks for insert to app_user with check (
  exists (select 1 from public.work_sessions s where s.id = session_id and s.user_id = (select app.uid())));
create policy app_update on public.breaks for update to app_user
  using (exists (select 1 from public.work_sessions s where s.id = session_id and s.user_id = (select app.uid())))
  with check (exists (select 1 from public.work_sessions s where s.id = session_id and s.user_id = (select app.uid())));

create policy app_select on public.correction_requests for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));
create policy app_insert on public.correction_requests for insert to app_user with check (
  user_id = (select app.uid()) and (select app.user_role()) = 'employee'
  and (session_id is null or exists (
    select 1 from public.work_sessions s where s.id = session_id and s.user_id = (select app.uid()))));
create policy app_update on public.correction_requests for update to app_user
  using ((select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id))
  with check ((select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));

create policy app_select on public.attendance_changes for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));

-- ---------------------------------------------------------------------------
-- app_user: leave. Days, accounts and the ledger are read-only for the app and
-- are written by database functions (phase 4).
-- ---------------------------------------------------------------------------

grant select, insert, update on public.leave_requests to app_user;
grant select on public.leave_request_days, public.leave_accounts, public.leave_ledger to app_user;

create policy app_select on public.leave_requests for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));
create policy app_insert on public.leave_requests for insert to app_user with check (
  user_id = (select app.uid()) and (select app.user_role()) in ('employee', 'manager'));
create policy app_update on public.leave_requests for update to app_user
  using ((select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id))
  with check ((select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));

create policy app_select on public.leave_request_days for select to app_user using (
  exists (select 1 from public.leave_requests r where r.id = leave_request_id));
create policy app_select on public.leave_accounts for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or app.manages_user(user_id));
create policy app_select on public.leave_ledger for select to app_user using (
  exists (select 1 from public.leave_accounts a where a.id = account_id));

-- ---------------------------------------------------------------------------
-- app_user: tasks
-- ---------------------------------------------------------------------------

grant select, insert, update on public.tasks to app_user;
grant select, insert on public.task_comments to app_user;
grant select, insert, delete on public.task_links to app_user;
grant select on public.task_status_history to app_user;

create policy app_select on public.tasks for select to app_user using (
  (select app.is_admin()) or assignee_id = (select app.uid()) or app.manages_team(team_id));
create policy app_insert on public.tasks for insert to app_user with check (
  (select app.is_admin()) or app.manages_team(team_id));
create policy app_update on public.tasks for update to app_user
  using ((select app.is_admin()) or assignee_id = (select app.uid()) or app.manages_team(team_id))
  with check ((select app.is_admin()) or assignee_id = (select app.uid()) or app.manages_team(team_id));

create policy app_select on public.task_status_history for select to app_user using (
  exists (select 1 from public.tasks t where t.id = task_id));

create policy app_select on public.task_comments for select to app_user using (
  exists (select 1 from public.tasks t where t.id = task_id));
create policy app_insert on public.task_comments for insert to app_user with check (
  author_id = (select app.uid()) and exists (select 1 from public.tasks t where t.id = task_id));

create policy app_select on public.task_links for select to app_user using (
  exists (select 1 from public.tasks t where t.id = task_id));
create policy app_insert on public.task_links for insert to app_user with check (
  added_by = (select app.uid()) and exists (select 1 from public.tasks t where t.id = task_id));
create policy app_delete on public.task_links for delete to app_user using (
  (select app.is_admin()) or added_by = (select app.uid())
  or exists (select 1 from public.tasks t where t.id = task_id and app.manages_team(t.team_id)));

-- ---------------------------------------------------------------------------
-- app_user: audit log
-- ---------------------------------------------------------------------------

grant select on public.audit_log to app_user;
create policy app_select on public.audit_log for select to app_user using ((select app.is_admin()));

-- ---------------------------------------------------------------------------
-- Every action not allowed above is denied by an explicit policy.
-- ---------------------------------------------------------------------------

do $$
declare
  t record;
  cmd text;
begin
  for t in select c.oid::regclass as name, c.oid from pg_class c
           where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace loop
    foreach cmd in array array['select', 'insert', 'update', 'delete'] loop
      if not exists (select 1 from pg_policy p where p.polrelid = t.oid and p.polname = 'app_' || cmd) then
        execute format('create policy app_%s on %s for %s to app_user %s (false)', cmd, t.name, cmd,
                       case when cmd = 'insert' then 'with check' else 'using' end);
      end if;
    end loop;
  end loop;
end $$;
