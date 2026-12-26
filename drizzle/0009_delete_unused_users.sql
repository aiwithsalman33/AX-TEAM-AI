-- An admin can delete a user who has no history, such as one created by
-- mistake. Everyone else can only be deactivated.

grant delete on public.profiles, public.auth_events, auth."user" to app_definer;
create policy definer_delete on public.profiles for delete to app_definer using (true);
create policy definer_delete on auth."user" for delete to app_definer using (true);
grant select on public.auth_events to app_definer;
create policy definer_select on public.auth_events for select to app_definer using (true);
create policy definer_delete on public.auth_events for delete to app_definer using (true);
grant select on public.audit_log to app_definer;
create policy definer_select on public.audit_log for select to app_definer using (true);

create function app.delete_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- The lock comes first, so two admins cannot delete each other.
  perform pg_advisory_xact_lock(hashtext('app.last_admin'));
  perform app.require_admin();
  if p_user = app.uid() then
    raise exception 'You cannot delete your own account' using errcode = 'check_violation';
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
    if not found then
      raise exception 'User not found' using errcode = 'check_violation';
    end if;
    delete from auth."user" u where u.id = p_user; -- also removes the password and sessions
  exception when foreign_key_violation then
    raise exception 'This user has attendance, leave, task or admin records, so they cannot be deleted. Deactivate them instead'
      using errcode = 'check_violation';
  end;
end $$;

alter function app.delete_user(uuid) owner to app_definer;
revoke execute on function app.delete_user(uuid) from public;
grant execute on function app.delete_user(uuid) to app_user;
