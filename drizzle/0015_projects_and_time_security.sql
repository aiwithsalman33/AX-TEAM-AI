-- Projects, stages and time on tasks.

do $$
declare t text;
begin
  foreach t in array array['projects', 'task_stages', 'task_time_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant select on public.%I to app_definer', t);
    execute format('create policy definer_select on public.%I for select to app_definer using (true)', t);
  end loop;
end $$;
grant insert, update on public.task_time_entries to app_definer;
create policy definer_insert on public.task_time_entries for insert to app_definer with check (true);
create policy definer_update on public.task_time_entries for update to app_definer using (true) with check (true);

grant select, insert, update on public.projects to app_user;
create policy app_select on public.projects for select to app_user using (
  (select app.is_admin()) or team_id = (select app.my_team_id()) or team_id = any ((select app.managed_teams())::uuid[]));
create policy app_insert on public.projects for insert to app_user with check (
  (select app.is_admin()) or app.manages_team(team_id));
create policy app_update on public.projects for update to app_user
  using ((select app.is_admin()) or app.manages_team(team_id))
  with check ((select app.is_admin()) or app.manages_team(team_id));

-- Whoever sees a task may see and update its stages. The person who added a stage
-- and the managers of the task may remove it.
grant select, insert, update, delete on public.task_stages to app_user;
create policy app_select on public.task_stages for select to app_user using (
  exists (select 1 from public.tasks t where t.id = task_id));
create policy app_insert on public.task_stages for insert to app_user with check (
  created_by = (select app.uid()) and exists (select 1 from public.tasks t where t.id = task_id));
create policy app_update on public.task_stages for update to app_user
  using (exists (select 1 from public.tasks t where t.id = task_id))
  with check (exists (select 1 from public.tasks t where t.id = task_id));
create policy app_delete on public.task_stages for delete to app_user using (
  (select app.is_admin()) or created_by = (select app.uid())
  or exists (select 1 from public.tasks t where t.id = task_id and app.manages_team(t.team_id)));

grant select on public.task_time_entries to app_user;
create policy app_select on public.task_time_entries for select to app_user using (
  (select app.is_admin()) or user_id = (select app.uid()) or user_id = any ((select app.managed_users())::uuid[]));

-- Every action not allowed above is denied by an explicit policy.
create policy app_delete on public.projects for delete to app_user using (false);
create policy app_insert on public.task_time_entries for insert to app_user with check (false);
create policy app_update on public.task_time_entries for update to app_user using (false);
create policy app_delete on public.task_time_entries for delete to app_user using (false);

create trigger audit after insert or update or delete on public.projects
  for each row execute function app.write_audit();
create trigger audit after insert or update or delete on public.task_stages
  for each row execute function app.write_audit();

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------

create function app.guard_project() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_app_call() then
    if tg_op = 'INSERT' then
      new.created_by := app.uid();
      new.created_at := now();
    elsif (new.id, new.team_id, new.created_by, new.created_at) is distinct from (old.id, old.team_id, old.created_by, old.created_at) then
      raise exception 'A project stays with its team' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.projects
  for each row execute function app.guard_project();

create function app.guard_task_stage() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not app.is_app_call() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.done_at := null;
    new.done_by := null;
    return new;
  end if;
  if (to_jsonb(new) - array['done_at', 'done_by']) is distinct from (to_jsonb(old) - array['done_at', 'done_by']) then
    raise exception 'Only the progress of a stage can be changed' using errcode = '42501';
  end if;
  if (new.done_at is null) = (old.done_at is null) then
    return old;
  end if;
  new.done_at := case when new.done_at is not null then now() end;
  new.done_by := case when new.done_at is not null then app.uid() end;
  return new;
end $$;
create trigger guard before insert or update on public.task_stages
  for each row execute function app.guard_task_stage();

create function app.guard_task_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is not null and not exists (
    select 1 from public.projects p where p.id = new.project_id and p.team_id = new.team_id) then
    raise exception 'The project belongs to another team' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard_project before insert or update of project_id, team_id on public.tasks
  for each row execute function app.guard_task_project();

create function app.guard_task_stages_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.task_stages s where s.task_id = new.id and s.done_at is null) then
    raise exception 'Finish every stage before you complete this task' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard_stages before update on public.tasks
  for each row when (new.status = 'completed' and old.status <> 'completed') execute function app.guard_task_stages_done();

-- ---------------------------------------------------------------------------
-- Time on tasks. It runs only while the person is checked in and not on a break.
-- ---------------------------------------------------------------------------

create function app.stop_time(p_user uuid, p_at timestamptz) returns void
language sql security definer set search_path = '' as $$
  update public.task_time_entries e set ended_at = greatest(e.started_at, p_at)
  where e.user_id = p_user and e.ended_at is null
$$;

create function app.start_task(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.uid();
  t public.tasks;
  open_session uuid;
  at timestamptz;
begin
  -- Locks the session, so nobody checks out or starts a break at the same moment.
  select w.id into open_session from public.work_sessions w
    where w.user_id = me and w.check_out_at is null and w.flagged_at is null for update;
  if open_session is null then
    raise exception 'Check in before you start a task' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.breaks b where b.session_id = open_session and b.end_at is null) then
    raise exception 'End your break before you start a task' using errcode = 'check_violation';
  end if;
  select * into t from public.tasks x where x.id = p_task and x.assignee_id = me and x.archived_at is null for update;
  if t.id is null then
    raise exception 'This task is not assigned to you' using errcode = '42501';
  end if;
  if t.status = 'completed' then
    raise exception 'This task is already completed' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.task_time_entries e where e.user_id = me and e.task_id = p_task and e.ended_at is null) then
    return;
  end if;
  at := clock_timestamp();
  perform app.stop_time(me, at);
  insert into public.task_time_entries (user_id, task_id, started_at) values (me, p_task, at);
  if t.status = 'todo' then
    update public.tasks x set status = 'in_progress', updated_at = now() where x.id = p_task;
  end if;
end $$;

create function app.pause_task() returns void
language sql security definer set search_path = '' as $$
  select app.stop_time(app.uid(), clock_timestamp())
$$;

-- A break pauses the task. It continues when the break ends.
create function app.time_on_break() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.work_sessions;
begin
  select * into s from public.work_sessions w where w.id = new.session_id;
  if tg_op = 'INSERT' then
    perform app.stop_time(s.user_id, new.start_at);
  elsif s.check_out_at is null and s.flagged_at is null then
    insert into public.task_time_entries (user_id, task_id, started_at)
    select e.user_id, e.task_id, new.end_at from public.task_time_entries e
      join public.tasks t on t.id = e.task_id
      where e.user_id = s.user_id and e.ended_at = new.start_at
        and t.assignee_id = s.user_id and t.status = 'in_progress' and t.archived_at is null
      order by e.started_at desc limit 1
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger pause_time after insert on public.breaks
  for each row when (new.end_at is null) execute function app.time_on_break();
create trigger continue_time after update of end_at on public.breaks
  for each row when (old.end_at is null and new.end_at is not null) execute function app.time_on_break();

-- Checking out stops the task. After a forgotten check-out the real end is unknown,
-- so the running entry counts as zero, like the session itself.
create function app.time_on_check_out() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.stop_time(new.user_id, coalesce(new.check_out_at, new.check_in_at));
  return null;
end $$;
create trigger stop_time after update on public.work_sessions
  for each row when (old.check_out_at is null and old.flagged_at is null
    and (new.check_out_at is not null or new.flagged_at is not null))
  execute function app.time_on_check_out();

create function app.time_on_task_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.task_time_entries e set ended_at = greatest(e.started_at, clock_timestamp())
    where e.task_id = new.id and e.ended_at is null;
  return null;
end $$;
create trigger stop_time after update on public.tasks
  for each row when (
    (new.status <> 'in_progress' and old.status = 'in_progress')
    or new.assignee_id is distinct from old.assignee_id or (new.archived_at is not null and old.archived_at is null))
  execute function app.time_on_task_change();

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- Progress of whole projects. An employee sees only their own modules in detail.
create function app.project_progress() returns table (project_id uuid, total integer, completed integer, in_progress integer, seconds double precision)
language sql stable security definer set search_path = '' as $$
  select p.id, count(t.id)::int, count(t.id) filter (where t.status = 'completed')::int, count(t.id) filter (where t.status = 'in_progress')::int,
    coalesce(sum((select sum(extract(epoch from coalesce(e.ended_at, now()) - e.started_at)) from public.task_time_entries e where e.task_id = t.id)), 0)::float
  from public.projects p left join public.tasks t on t.project_id = p.id and t.archived_at is null
  where app.is_admin() or p.team_id = app.my_team_id() or p.team_id = any (app.managed_teams())
  group by p.id
$$;

-- Who decides on a leave request, for the email about it. Only its owner may ask.
create function app.leave_approvers(p_request uuid) returns table (name text, email text)
language sql stable security definer set search_path = '' as $$
  with owner as (
    select r.user_id, p.team_id from public.leave_requests r join public.profiles p on p.user_id = r.user_id
    where r.id = p_request and r.user_id = app.uid()),
  managers as (
    select p.name, p.email from owner o join public.team_managers m on m.team_id = o.team_id
    join public.profiles p on p.user_id = m.manager_id where p.deactivated_at is null and p.user_id <> o.user_id)
  select * from managers
  union all
  select p.name, p.email from public.profiles p
  where p.role = 'admin' and p.deactivated_at is null and exists (select 1 from owner) and not exists (select 1 from managers)
$$;

create or replace function app.task_people(p_task uuid) returns table (user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.name from public.profiles p
  where exists (
      select 1 from public.tasks t where t.id = p_task
        and (app.is_admin() or t.assignee_id = app.uid() or app.manages_team(t.team_id)))
    and p.user_id in (
      select t.created_by from public.tasks t where t.id = p_task
      union select t.assignee_id from public.tasks t where t.id = p_task
      union select c.author_id from public.task_comments c where c.task_id = p_task
      union select h.changed_by from public.task_status_history h where h.task_id = p_task
      union select l.added_by from public.task_links l where l.task_id = p_task
      union select s.done_by from public.task_stages s where s.task_id = p_task
      union select e.user_id from public.task_time_entries e where e.task_id = p_task)
$$;

-- Users may also record that they have seen the tour.
create or replace function app.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
declare
  own constant text[] := array['name', 'phone', 'tour_done_at'];
begin
  if app.is_app_call() and not app.is_admin() and (to_jsonb(new) - own) is distinct from (to_jsonb(old) - own) then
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

do $$
declare f text;
begin
  foreach f in array array[
    'app.guard_task_project()', 'app.guard_task_stages_done()', 'app.stop_time(uuid, timestamptz)', 'app.start_task(uuid)', 'app.pause_task()',
    'app.time_on_break()', 'app.time_on_check_out()', 'app.time_on_task_change()', 'app.project_progress()', 'app.leave_approvers(uuid)'] loop
    execute format('alter function %s owner to app_definer', f);
    execute format('revoke execute on function %s from public', f);
  end loop;
end $$;
revoke execute on function app.guard_project(), app.guard_task_stage() from public;
grant execute on function app.stop_time(uuid, timestamptz) to app_definer;
grant execute on function app.start_task(uuid), app.pause_task(), app.project_progress(), app.leave_approvers(uuid) to app_user;
