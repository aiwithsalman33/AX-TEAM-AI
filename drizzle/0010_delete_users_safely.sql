-- Deleting a user and opening leave accounts for everyone can happen at the same
-- moment. Both now lock the profile first, so neither sees half of the other.

create or replace function app.ensure_leave_accounts() returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  -- A profile that is deleted meanwhile is skipped.
  for r in
    select p.user_id, t.id as type_id
    from public.profiles p cross join public.leave_types t
    where p.role <> 'admin' and p.deactivated_at is null and t.archived_at is null and t.days_per_year is not null
    order by p.user_id, t.id
    for key share of p
  loop
    perform app.ensure_leave_account(r.user_id, r.type_id, app.leave_year_of(app.today()));
  end loop;
end $$;

create or replace function app.delete_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- The lock comes first, so two admins cannot delete each other.
  perform pg_advisory_xact_lock(hashtext('app.last_admin'));
  perform app.require_admin();
  if p_user = app.uid() then
    raise exception 'You cannot delete your own account' using errcode = 'check_violation';
  end if;
  -- Waits for leave accounts that are being opened, and holds back new ones.
  perform 1 from public.profiles p where p.user_id = p_user for update;
  if not found then
    raise exception 'User not found' using errcode = 'check_violation';
  end if;
  begin
    -- The audit log has no foreign key, so it is checked here.
    if exists (select 1 from public.audit_log l where l.actor_id = p_user) then
      raise foreign_key_violation;
    end if;
    delete from public.auth_events e where e.user_id = p_user;
    delete from public.team_managers m where m.manager_id = p_user;
    -- Yearly credits are opened for everyone. Days taken belong to a request, which blocks the deletion.
    delete from public.leave_ledger l using public.leave_accounts a
      where a.id = l.account_id and a.user_id = p_user and l.leave_request_id is null;
    delete from public.leave_accounts a where a.user_id = p_user;
    -- Any other record of this user refuses the next statement through its foreign key.
    delete from public.profiles p where p.user_id = p_user;
    delete from auth."user" u where u.id = p_user; -- also removes the password and sessions
  exception when foreign_key_violation then
    raise exception 'This user has attendance, leave, task or admin records, so they cannot be deleted. Deactivate them instead'
      using errcode = 'check_violation';
  end;
end $$;
