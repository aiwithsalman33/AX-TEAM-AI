import type { Metadata } from "next";
import { FormDialog } from "@/components/action-form";
import { PageTitle, Section } from "@/components/page";
import { withUser } from "@/db/client";
import { requestCorrectionAction } from "@/features/attendance/actions";
import { CorrectionForm } from "@/features/attendance/correction-form";
import { attendanceDays, clock, corrections, sessionsBetween } from "@/features/attendance/service";
import { correctionDefaults, CorrectionList, DayTable, SessionTable } from "@/features/attendance/views";
import { ReportFilterForm } from "@/features/reports/filter-form";
import { parseFilter } from "@/features/reports/service";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Attendance" };

export default async function EmployeeAttendance({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("employee");
  const params = await searchParams;
  const { now, timezone, filter, error, sessions, days, requests } = await withUser(user.id, async (tx) => {
    const c = await clock(tx);
    const parsed = parseFilter(params, c.today);
    const { from, to } = parsed.filter;
    return {
      ...c, ...parsed, sessions: (await sessionsBetween(tx, from, to, user.id)).reverse(),
      days: (await attendanceDays(tx, from, to, { userId: user.id })).reverse(), requests: await corrections(tx, { userId: user.id }),
    };
  });
  return (
    <>
      <PageTitle title="Attendance">
        <FormDialog trigger="Add a missing session" title="Add a missing session" description="Your manager must approve this.">
          <CorrectionForm action={requestCorrectionAction} submit="Send request" />
        </FormDialog>
      </PageTitle>
      <ReportFilterForm filter={filter} error={error} />
      <Section title="Sessions">
        <SessionTable
          sessions={sessions} timezone={timezone} now={now} empty="There are no sessions in this period."
          action={(s) => (s.checkOutAt || s.flaggedAt) && (
            <FormDialog trigger="Correct" title="Request a correction" description="Your manager must approve this. The recorded times are kept in the history.">
              <CorrectionForm action={requestCorrectionAction} submit="Send request" defaults={correctionDefaults(s, timezone)} />
            </FormDialog>
          )}
        />
      </Section>
      <Section title="By day"><DayTable days={days.map((d) => ({ ...d, name: undefined }))} timezone={timezone} /></Section>
      <Section title="My correction requests"><CorrectionList items={requests} timezone={timezone} mode="own" /></Section>
    </>
  );
}
