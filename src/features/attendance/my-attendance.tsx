import { FormDialog } from "@/components/action-form";
import { PageTitle, Section } from "@/components/page";
import { withUser } from "@/db/client";
import { ReportFilterForm } from "@/features/reports/filter-form";
import { parseFilter } from "@/features/reports/service";
import type { CurrentUser } from "@/lib/session";
import { requestCorrectionAction } from "./actions";
import { CorrectionForm } from "./correction-form";
import { attendanceDays, clock, corrections, sessionsBetween } from "./service";
import { correctionDefaults, CorrectionList, DayTable, SessionTable } from "./views";

/** The user's own sessions, days and correction requests. */
export async function MyAttendance({ user, params, title }: { user: CurrentUser; params: Record<string, string>; title: string }) {
  const { now, timezone, filter, error, sessions, days, requests } = await withUser(user.id, async (tx) => {
    const c = await clock(tx);
    const parsed = parseFilter(params, c.today);
    const { from, to } = parsed.filter;
    return {
      ...c, ...parsed, sessions: (await sessionsBetween(tx, from, to, user.id)).reverse(),
      days: (await attendanceDays(tx, from, to, { userId: user.id })).reverse(), requests: await corrections(tx, { userId: user.id }),
    };
  });
  const approval = `${user.role === "manager" ? "An admin" : "Your manager"} must approve this.`;
  return (
    <>
      <PageTitle title={title}>
        <FormDialog trigger="Add a missing session" title="Add a missing session" description={approval}>
          <CorrectionForm action={requestCorrectionAction} submit="Send request" />
        </FormDialog>
      </PageTitle>
      <ReportFilterForm filter={filter} error={error} />
      <Section title="Sessions">
        <SessionTable
          sessions={sessions} timezone={timezone} now={now} empty="There are no sessions in this period."
          action={(s) => (s.checkOutAt || s.flaggedAt) && (
            <FormDialog trigger="Correct" title="Request a correction" description={`${approval} The recorded times are kept in the history.`}>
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
