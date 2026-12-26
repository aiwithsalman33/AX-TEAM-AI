-- Starting values. An admin can change all of them in the app.
insert into public.company_settings (id) values (1);

insert into public.shift_settings (effective_from, start_time, end_time, grace_minutes, weekly_off_days)
values ('2000-01-01', '09:30', '18:30', 10, '{7}');

insert into public.leave_types (name, days_per_year, notice_days, carry_forward_max_days, certificate_after_days)
values
  ('Casual', 12, 1, 0, null),
  ('Sick', 12, 0, 0, 2),
  ('Earned', 12, 7, 30, null),
  ('Loss of pay', null, 1, 0, null);
