-- A manager adds people to their own teams, always as employees. Other roles and
-- teams stay with the admin.
create function app.invite_member(
  p_name text, p_email text, p_password_hash text, p_team uuid, p_phone text, p_joining date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
begin
  if not app.manages_team(p_team)
    or not exists (select 1 from public.teams t where t.id = p_team and t.archived_at is null) then
    raise exception 'You can only invite people to a team you manage' using errcode = '42501';
  end if;
  insert into auth."user" (id, name, email, email_verified) values (new_id, p_name, lower(p_email), true);
  insert into auth.account (account_id, provider_id, user_id, password) values (new_id::text, 'credential', new_id, p_password_hash);
  insert into public.profiles (user_id, role, team_id, name, email, phone, joining_date)
  values (new_id, 'employee', p_team, p_name, lower(p_email), p_phone, p_joining);
  return new_id;
end $$;
alter function app.invite_member(text, text, text, uuid, text, date) owner to app_definer;
revoke execute on function app.invite_member(text, text, text, uuid, text, date) from public;
grant execute on function app.invite_member(text, text, text, uuid, text, date) to app_user;
