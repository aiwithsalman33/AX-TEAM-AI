import type { Metadata } from "next";
import { PageTitle, Section } from "@/components/page";
import { withUser } from "@/db/client";
import { attendanceDays, attendanceHistory, clock, corrections, loginHistory } from "@/features/attendance/service";
import { ChangeHistory, CorrectionList, DayTable, LoginHistory } from "@/features/attendance/views";
import { listTeams } from "@/features/people/service";
import { ReportFilterForm } from "@/features/reports/filter-form";
import { parseFilter } from "@/features/reports/service";
import { requireUser } from "@/lib/session";
import { addDays } from "@/lib/time";

export const metadata: Metadata = { title: "Attendance" };

export default async function ManagerAttendance({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("manager");
  const params = await searchParams;
  const data = await withUser(user.id, async (tx) => {
    const c = await clock(tx);
    const parsed = parseFilter({ from: addDays(c.today, -6), to: c.today, ...params }, c.today);
    const { from, to, team } = parsed.filter;
    return {
      ...c, ...parsed, teams: await listTeams(tx), days: (await attendanceDays(tx, from, to, { teamId: team })).sort((a, b) => b.date.localeCompare(a.date)),
      pending: await corrections(tx, { pendingOnly: true, exceptUserId: user.id }), history: await attendanceHistory(tx), logins: await loginHistory(tx),
    };
  });
  return (
    <>
      <PageTitle title="Attendance" />
      <Section title="Correction requests"><CorrectionList items={data.pending} timezone={data.timezone} mode="decide" /></Section>
      <ReportFilterForm filter={data.filter} error={data.error} teams={data.teams} />
      <Section title="Check-in and check-out"><DayTable days={data.days.filter((d) => d.userId !== user.id)} timezone={data.timezone} base="/manager/team" /></Section>
      <Section title="Login and logout history"><LoginHistory items={data.logins} timezone={data.timezone} /></Section>
      <Section title="Correction history"><ChangeHistory items={data.history} timezone={data.timezone} names={new Map([[user.id, user.name]])} /></Section>
    </>
  );
}
