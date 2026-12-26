import type { Metadata } from "next";
import { FormDialog } from "@/components/action-form";
import { PageTitle, Section, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { adminCorrectAction } from "@/features/attendance/actions";
import { CorrectionForm } from "@/features/attendance/correction-form";
import { attendanceDays, attendanceHistory, clock, corrections, employees, loginHistory, sessionsBetween } from "@/features/attendance/service";
import { ChangeHistory, correctionDefaults, CorrectionList, DayTable, LoginHistory, SessionTable } from "@/features/attendance/views";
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
    const parsed = parseFilter({ from: addDays(c.today, -6), to: c.today, ...params }, c.today);
    const { from, to, team, department } = parsed.filter;
    const people = await employees(tx, { teamId: team, departmentId: department }, true);
    const shown = new Set(people.map((p) => p.id));
    return {
      ...c, ...parsed, people, teams: await listTeams(tx), departments: await listDepartments(tx), users: await listUsers(tx),
      days: (await attendanceDays(tx, from, to, { teamId: team, departmentId: department })).sort((a, b) => b.date.localeCompare(a.date)),
      sessions: (await sessionsBetween(tx, from, to)).filter((s) => shown.has(s.userId)).reverse(),
      pending: await corrections(tx, { pendingOnly: true }), history: await attendanceHistory(tx), logins: await loginHistory(tx),
    };
  });
  const names = new Map(data.users.map((u) => [u.profile.userId, u.profile.name]));
  const byPerson = Map.groupBy(data.sessions, (s) => s.userId);
  return (
    <>
      <PageTitle title="Attendance">
        <FormDialog trigger="Add a session" title="Add a missing session" description="The change and your reason are recorded.">
          <CorrectionForm action={adminCorrectAction} submit="Add session" people={data.people.filter((p) => !p.deactivatedAt).map((p) => ({ value: p.id, label: p.name }))} />
        </FormDialog>
      </PageTitle>
      <Section title="Correction requests"><CorrectionList items={data.pending} timezone={data.timezone} mode="decide" /></Section>
      <ReportFilterForm filter={data.filter} error={data.error} teams={data.teams} departments={data.departments} />
      <Section title="By day"><DayTable days={data.days} timezone={data.timezone} /></Section>
      <Section title="Sessions">
        {byPerson.size === 0 && <SessionTable sessions={[]} timezone={data.timezone} now={data.now} empty="There are no sessions in this period." />}
        <div className="grid gap-3">
          {[...byPerson].map(([id, sessions]) => (
            <details key={id} className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">{names.get(id)} ({sessions.length}) {sessions.some((s) => s.flaggedAt && !s.checkOutAt) && <Tag tone="bad">Needs correction</Tag>}</summary>
              <SessionTable
                sessions={sessions} timezone={data.timezone} now={data.now} empty=""
                action={(s) => (
                  <FormDialog trigger="Correct" title={`Correct ${names.get(id)}'s session`} description="The old times are kept in the history.">
                    <CorrectionForm action={adminCorrectAction} submit="Save correction" userId={id} defaults={correctionDefaults(s, data.timezone)} />
                  </FormDialog>
                )}
              />
            </details>
          ))}
        </div>
      </Section>
      <Section title="Correction history"><ChangeHistory items={data.history} timezone={data.timezone} names={names} /></Section>
      <Section title="Login and logout history"><LoginHistory items={data.logins} timezone={data.timezone} /></Section>
    </>
  );
}
