-- Requests for an account. app_auth may only add one; admins see and decide
-- through the functions below, which never return the password hash.

alter table auth.signup_request enable row level security;
alter table auth.signup_request force row level security;

grant select (id, email), insert on auth.signup_request to app_auth;
create policy auth_select on auth.signup_request for select to app_auth using (true);
create policy auth_insert on auth.signup_request for insert to app_auth with check (true);
create policy auth_update on auth.signup_request for update to app_auth using (false) with check (false);
create policy auth_delete on auth.signup_request for delete to app_auth using (false);

grant select, delete on auth.signup_request to app_definer;
create policy definer_select on auth.signup_request for select to app_definer using (true);
create policy definer_delete on auth.signup_request for delete to app_definer using (true);

create function app.signup_requests()
returns table (id uuid, name text, email text, phone text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, r.email, r.phone, r.created_at from auth.signup_request r
  where app.is_admin() order by r.created_at, r.id
$$;

-- Deleting the row first means that two admins cannot both decide on it.
create function app.approve_signup(
  p_request uuid, p_name text, p_role public.user_role, p_team uuid, p_phone text, p_joining date
) returns table (user_id uuid, email text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  r auth.signup_request;
  new_id uuid;
begin
  perform app.require_admin();
  delete from auth.signup_request s where s.id = p_request returning s.* into r;
  if not found then
    raise exception 'This request was already handled' using errcode = 'check_violation';
  end if;
  new_id := app.create_user(p_name, r.email, r.password, p_role, p_team, p_phone, p_joining);
  -- The person chose this password, so it is not a temporary one.
  update public.profiles p set must_change_password = false where p.user_id = new_id;
  return query select new_id, r.email;
end $$;

create function app.reject_signup(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r auth.signup_request;
begin
  perform app.require_admin();
  delete from auth.signup_request s where s.id = p_request returning s.* into r;
  if not found then
    raise exception 'This request was already handled' using errcode = 'check_violation';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, before)
  values (app.uid(), 'reject', 'signup_request', p_request, jsonb_build_object('name', r.name, 'email', r.email));
end $$;

alter function app.signup_requests() owner to app_definer;
alter function app.approve_signup(uuid, text, public.user_role, uuid, text, date) owner to app_definer;
alter function app.reject_signup(uuid) owner to app_definer;
revoke execute on function app.signup_requests(), app.approve_signup(uuid, text, public.user_role, uuid, text, date), app.reject_signup(uuid) from public;
grant execute on function app.signup_requests(), app.approve_signup(uuid, text, public.user_role, uuid, text, date), app.reject_signup(uuid) to app_user;
