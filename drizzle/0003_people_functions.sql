-- Accounts, teams and names. Creating a user writes to the auth schema and to
-- profiles in one transaction, so app_user calls a function that checks for an
-- admin instead of getting access to password hashes.

grant select, insert, update on auth."user", auth.account to app_definer;
create policy definer_select on auth."user" for select to app_definer using (true);
create policy definer_insert on auth."user" for insert to app_definer with check (true);
create policy definer_update on auth."user" for update to app_definer using (true) with check (true);
create policy definer_select on auth.account for select to app_definer using (true);
create policy definer_insert on auth.account for insert to app_definer with check (true);
create policy definer_update on auth.account for update to app_definer using (true) with check (true);
grant insert on public.profiles to app_definer;
create policy definer_insert on public.profiles for insert to app_definer with check (true);
grant select on public.teams, public.departments, public.task_comments, public.task_status_history to app_definer;
create policy definer_select on public.teams for select to app_definer using (true);
create policy definer_select on public.departments for select to app_definer using (true);
create policy definer_select on public.task_comments for select to app_definer using (true);
create policy definer_select on public.task_status_history for select to app_definer using (true);

create function app.require_admin() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not app.is_admin() then
    raise exception 'Only an admin can do this' using errcode = '42501';
  end if;
end $$;

create function app.create_user(
  p_name text, p_email text, p_password_hash text, p_role public.user_role, p_team uuid, p_phone text, p_joining date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
begin
  perform app.require_admin();
  insert into auth."user" (id, name, email, email_verified) values (new_id, p_name, lower(p_email), true);
  insert into auth.account (account_id, provider_id, user_id, password) values (new_id::text, 'credential', new_id, p_password_hash);
  insert into public.profiles (user_id, role, team_id, name, email, phone, joining_date)
  values (new_id, p_role, p_team, p_name, lower(p_email), p_phone, p_joining);
  return new_id;
end $$;

create function app.reset_password(p_user uuid, p_password_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update auth.account set password = p_password_hash, updated_at = now()
    where user_id = p_user and provider_id = 'credential';
  if not found then
    raise exception 'User not found' using errcode = 'check_violation';
  end if;
  update public.profiles set must_change_password = true where user_id = p_user;
  delete from auth.session where user_id = p_user;
  insert into public.audit_log (actor_id, action, entity, entity_id) values (app.uid(), 'password_reset', 'profiles', p_user);
end $$;

create function app.change_email(p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update auth."user" set email = lower(p_email), updated_at = now() where id = p_user;
end $$;

create function app.guard_archive() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'departments' then
    if exists (select 1 from public.teams t where t.department_id = new.id and t.archived_at is null) then
      raise exception 'Archive the teams in this department first' using errcode = 'check_violation';
    end if;
  elsif exists (select 1 from public.profiles p where p.team_id = new.id and p.deactivated_at is null) then
    raise exception 'Move or deactivate the members of this team first' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard_archive before update on public.departments
  for each row when (new.archived_at is not null and old.archived_at is null) execute function app.guard_archive();
create trigger guard_archive before update on public.teams
  for each row when (new.archived_at is not null and old.archived_at is null) execute function app.guard_archive();

create function app.guard_member_team() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.team_id is not null and new.deactivated_at is null
     and exists (select 1 from public.teams t where t.id = new.team_id and t.archived_at is not null) then
    raise exception 'This team is archived' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger guard_team before insert or update of team_id, deactivated_at on public.profiles
  for each row execute function app.guard_member_team();

-- What an employee may know about their own team: its name and its managers.
create function app.my_team() returns table (team_name text, department_name text, managers text[])
language sql stable security definer set search_path = '' as $$
  select t.name, d.name, coalesce((
    select array_agg(p.name order by p.name) from public.team_managers m
    join public.profiles p on p.user_id = m.manager_id
    where m.team_id = t.id and p.deactivated_at is null), '{}')
  from public.teams t join public.departments d on d.id = t.department_id
  where t.id = app.my_team_id()
$$;

-- Names of the people involved in one task, for users who can see that task.
create function app.task_people(p_task uuid) returns table (user_id uuid, name text)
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
      union select l.added_by from public.task_links l where l.task_id = p_task)
$$;

-- The shift for today or later can be replaced; earlier shifts are history.
drop policy app_update on public.shift_settings;
create policy app_update on public.shift_settings for update to app_user
  using ((select app.is_admin()) and effective_from >= (select app.today()))
  with check ((select app.is_admin()) and effective_from >= (select app.today()));
drop policy app_insert on public.shift_settings;
create policy app_insert on public.shift_settings for insert to app_user
  with check ((select app.is_admin()) and effective_from >= (select app.today()));

alter function app.create_user(text, text, text, public.user_role, uuid, text, date) owner to app_definer;
alter function app.reset_password(uuid, text) owner to app_definer;
alter function app.change_email(uuid, text) owner to app_definer;
alter function app.guard_archive() owner to app_definer;
alter function app.guard_member_team() owner to app_definer;
alter function app.my_team() owner to app_definer;
alter function app.task_people(uuid) owner to app_definer;
revoke execute on all functions in schema app from public;
grant execute on function app.require_admin() to app_user, app_definer;
grant execute on function
  app.create_user(text, text, text, public.user_role, uuid, text, date), app.reset_password(uuid, text),
  app.change_email(uuid, text), app.my_team(), app.task_people(uuid)
  to app_user;
