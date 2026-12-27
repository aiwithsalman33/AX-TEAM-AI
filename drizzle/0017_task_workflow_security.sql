-- The workflow of a task: backlog, to do, in progress, in review, done.
--
-- PostgreSQL does not allow a new enum value to be used in the transaction that adds
-- it. The new values therefore appear only inside plpgsql bodies, which are not
-- evaluated until they run.

-- Managers of a team can be given its tasks too.
create or replace function app.is_team_member(target uuid, team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = target and p.deactivated_at is null
      and (p.team_id = team or (p.role = 'manager' and exists (
        select 1 from public.team_managers m where m.team_id = team and m.manager_id = target))))
$$;

create or replace function app.guard_task() returns trigger
language plpgsql set search_path = '' as $$
declare
  can_manage boolean;
  step_from integer;
  step_to integer;
begin
  if app.is_app_call() then
    if tg_op = 'INSERT' then
      new.created_by := app.uid();
      new.created_at := now();
      if new.status <> 'backlog' then
        new.status := 'todo';
      end if;
    else
      can_manage := app.is_admin() or app.manages_team(old.team_id);
      if (new.id, new.number, new.created_by, new.created_at) is distinct from (old.id, old.number, old.created_by, old.created_at) then
        raise exception 'This field cannot be changed' using errcode = '42501';
      end if;
      if not can_manage and (to_jsonb(new) - array['status', 'updated_at'])
                            is distinct from (to_jsonb(old) - array['status', 'updated_at']) then
        raise exception 'You can only change the status of this task' using errcode = '42501';
      end if;
      if new.status is distinct from old.status then
        step_from := array_position(enum_range(null::public.task_status), old.status);
        step_to := array_position(enum_range(null::public.task_status), new.status);
        if not can_manage and step_to < step_from then
          raise exception 'Only a manager or admin can move a task back' using errcode = '42501';
        end if;
        if step_to > step_from + 1 then
          raise exception 'A task moves one step at a time: to do, in progress, in review, done' using errcode = 'check_violation';
        end if;
        if not can_manage and old.status = 'backlog' then
          raise exception 'A manager or admin must plan this task first' using errcode = '42501';
        end if;
        if new.status = 'completed' then
          if not can_manage then
            raise exception 'A manager or admin must approve this task' using errcode = '42501';
          end if;
          if not app.is_admin() and (old.assignee_id = app.uid() or new.assignee_id = app.uid()) then
            raise exception 'Another manager or an admin must approve your own work' using errcode = '42501';
          end if;
        end if;
      end if;
    end if;
    new.updated_at := now();
  end if;

  if new.assignee_id is not null
     and (tg_op = 'INSERT' or (new.assignee_id, new.team_id) is distinct from (old.assignee_id, old.team_id))
     and not app.is_team_member(new.assignee_id, new.team_id) then
    raise exception 'The assignee must be an active member or manager of the team' using errcode = 'check_violation';
  end if;
  if new.status in ('in_review', 'completed') and new.type = 'video_edit'
     and not exists (select 1 from public.task_links l where l.task_id = new.id) then
    raise exception 'A video edit task needs a Drive link before it goes to review' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create or replace function app.guard_task_link_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Locks the task so it cannot move on while its last link is removed.
  perform 1 from public.tasks t
    where t.id = old.task_id and t.type = 'video_edit' and t.status in ('in_review', 'completed') for update;
  if found and not exists (
    select 1 from public.task_links l where l.task_id = old.task_id and l.id <> old.id) then
    raise exception 'A video edit task in review or done must keep a Drive link' using errcode = 'check_violation';
  end if;
  return old;
end $$;

-- Stages are finished before the review, not only before the end.
create or replace function app.guard_task_stages_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('in_review', 'completed') and new.status > old.status
     and exists (select 1 from public.task_stages s where s.task_id = new.id and s.done_at is null) then
    raise exception 'Finish every stage before this task moves on' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger guard_stages on public.tasks;
create trigger guard_stages before update on public.tasks
  for each row when (new.status is distinct from old.status) execute function app.guard_task_stages_done();

create or replace function app.start_task(p_task uuid) returns void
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
  if t.status = 'backlog' then
    raise exception 'This task is still in the backlog' using errcode = 'check_violation';
  elsif t.status = 'in_review' then
    raise exception 'This task is in review' using errcode = 'check_violation';
  elsif t.status = 'completed' then
    raise exception 'This task is already done' using errcode = 'check_violation';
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

-- A task in review still counts as in progress.
create or replace function app.project_progress() returns table (project_id uuid, total integer, completed integer, in_progress integer, seconds double precision)
language sql stable security definer set search_path = '' as $$
  select p.id, count(t.id)::int, count(t.id) filter (where t.status = 'completed')::int,
    count(t.id) filter (where t.status > 'todo' and t.status < 'completed')::int,
    coalesce(sum((select sum(extract(epoch from coalesce(e.ended_at, now()) - e.started_at)) from public.task_time_entries e where e.task_id = t.id)), 0)::float
  from public.projects p left join public.tasks t on t.project_id = p.id and t.archived_at is null
  where app.is_admin() or p.team_id = app.my_team_id() or p.team_id = any (app.managed_teams())
  group by p.id
$$;

-- ---------------------------------------------------------------------------
-- Reading. Managers cannot read each other's profiles, so names come from here.
-- ---------------------------------------------------------------------------

-- Who can be given a task, per team, for the managers of that team and admins.
create function app.assignable_people() returns table (team_id uuid, user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.team_id, p.user_id, p.name from public.profiles p
    where p.team_id is not null and p.deactivated_at is null and (app.is_admin() or p.team_id = any (app.managed_teams()))
  union all
  select m.team_id, p.user_id, p.name from public.team_managers m join public.profiles p on p.user_id = m.manager_id
    where p.role = 'manager' and p.deactivated_at is null and (app.is_admin() or m.team_id = any (app.managed_teams()))
$$;

-- The name of the assignee, for people who may see the task.
create function app.task_assignee(p_task uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.name from public.tasks t join public.profiles p on p.user_id = t.assignee_id
  where t.id = p_task and (app.is_admin() or t.assignee_id = app.uid() or app.manages_team(t.team_id))
$$;

-- Whether a manager other than the assignee can approve the task. If not, an admin does.
create function app.task_has_reviewer(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tasks t join public.team_managers m on m.team_id = t.team_id join public.profiles p on p.user_id = m.manager_id
    where t.id = p_task and p.role = 'manager' and p.deactivated_at is null and p.user_id is distinct from t.assignee_id
      and (app.is_admin() or t.assignee_id = app.uid() or app.manages_team(t.team_id)))
$$;

do $$
declare f text;
begin
  foreach f in array array['app.assignable_people()', 'app.task_assignee(uuid)', 'app.task_has_reviewer(uuid)'] loop
    execute format('alter function %s owner to app_definer', f);
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to app_user', f);
  end loop;
end $$;
