import type { Metadata } from "next";
import { FormDialog } from "@/components/action-form";
import { PageTitle, Section } from "@/components/page";
import { withUser } from "@/db/client";
import { adminCorrectAction } from "@/features/attendance/actions";
import { CorrectionForm } from "@/features/attendance/correction-form";
import { attendanceDays, attendanceHistory, clock, corrections, forgottenCheckOuts, loginHistory, staff } from "@/features/attendance/service";
import { ChangeHistory, CorrectionList, CorrectSession, DayTable, LoginHistory, SessionTable } from "@/features/attendance/views";
import { listDepartments, listTeams, listUsers } from "@/features/people/service";
import { ReportFilterForm } from "@/features/reports/filter-form";
import { parseFilter } from "@/features/reports/service";
import { requireUser } from "@/lib/session";
import { addDays } from "@/lib/time";

export const metadata: Metadata = { title: "Attendance" };

export default async function AdminAttendance({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("admin");
  const params = await searchParams;
  const data = await withUser(user.id, async (tx) => {
    const c = await clock(tx);
    const parsed = parseFilter({ from: addDays(c.today, -1), to: c.today, ...params }, c.today);
    const { from, to, team, department } = parsed.filter;
    const people = await staff(tx, { teamId: team, departmentId: department }, true);
    return {
      ...c, ...parsed, people, teams: await listTeams(tx), departments: await listDepartments(tx), users: await listUsers(tx),
      days: (await attendanceDays(tx, from, to, { teamId: team, departmentId: department })).sort((a, b) => b.date.localeCompare(a.date)),
      forgotten: await forgottenCheckOuts(tx),
      pending: await corrections(tx, { pendingOnly: true }), history: await attendanceHistory(tx), logins: await loginHistory(tx),
    };
  });
  const names = new Map(data.users.map((u) => [u.profile.userId, u.profile.name]));
  return (
    <>
      <PageTitle title="Attendance" description="Choose a name to see or correct that person's sessions.">
        <FormDialog trigger="Add a session" title="Add a missing session" description="The change and your reason are recorded.">
          <CorrectionForm action={adminCorrectAction} submit="Add session" people={data.people.filter((p) => !p.deactivatedAt).map((p) => ({ value: p.id, label: p.name }))} />
        </FormDialog>
      </PageTitle>
      <Section title="Correction requests"><CorrectionList items={data.pending} timezone={data.timezone} mode="decide" /></Section>
      {data.forgotten.length > 0 && (
        <Section title="Forgotten check-outs">
          <SessionTable
            sessions={data.forgotten} timezone={data.timezone} now={data.now} empty="" names={names}
            action={(s) => <CorrectSession session={s} userId={s.userId} name={names.get(s.userId) ?? ""} timezone={data.timezone} />}
          />
        </Section>
      )}
      <ReportFilterForm filter={data.filter} error={data.error} teams={data.teams} departments={data.departments} />
      <Section title="By day"><DayTable days={data.days} timezone={data.timezone} base="/admin/users" /></Section>
      <Section title="Correction history"><ChangeHistory items={data.history} timezone={data.timezone} names={names} /></Section>
      <Section title="Login and logout history"><LoginHistory items={data.logins} timezone={data.timezone} /></Section>
    </>
  );
}
