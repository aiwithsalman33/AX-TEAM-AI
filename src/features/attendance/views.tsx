import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { TextField } from "@/components/fields";
import { DataTable, StatusTag, Tag } from "@/components/page";
import { DAY_LABELS } from "@/features/reports/service";
import { formatDate, formatDateTime, formatDuration, formatTime, toLocalDateTime } from "@/lib/time";
import { cancelCorrectionAction, decideCorrectionAction } from "./actions";
import type { CorrectionDefaults } from "./correction-form";
import type { attendanceHistory, corrections, LiveRow, loginHistory } from "./service";
import { type DaySummary, sessionStatus, sessionTotals, type WorkSession } from "./summary";

export function LiveBoard({ rows, timezone }: { rows: LiveRow[]; timezone: string }) {
  return (
    <DataTable
      head={["Name", "Team", "Status", "Check in", "Hours today", "Break", "Current task"]}
      empty="There are no employees here yet."
      rows={rows.map((r) => ({
        key: r.id,
        cells: [
          <span key="n" className="font-medium">{r.name}</span>, r.team, <StatusTag key="s" value={r.status} />, formatTime(r.checkInAt, timezone),
          formatDuration(r.workedMs), formatDuration(r.breakMs), r.currentTask ? <span key="t" className="block max-w-56 truncate">{r.currentTask}</span> : "–",
        ],
      }))}
    />
  );
}

/** Values for a correction form. A forgotten check-out stays empty. */
export const correctionDefaults = (s: WorkSession, timezone: string): CorrectionDefaults => ({
  sessionId: s.id,
  checkInAt: toLocalDateTime(s.checkInAt, timezone),
  checkOutAt: s.checkOutAt ? toLocalDateTime(s.checkOutAt, timezone) : undefined,
  breaks: s.breaks.map((b) => ({ start: toLocalDateTime(b.startAt, timezone), end: b.endAt ? toLocalDateTime(b.endAt, timezone) : "" })),
});

export function SessionTable({ sessions, timezone, now, action, empty }: {
  sessions: WorkSession[]; timezone: string; now: Date; action?: (s: WorkSession) => React.ReactNode; empty: string;
}) {
  return (
    <DataTable
      head={["Date", "Check in", "Check out", "Break", "Worked", "Status", ...(action ? [""] : [])]}
      empty={empty}
      rows={sessions.map((s) => {
        const totals = sessionTotals(s, now);
        return {
          key: s.id,
          cells: [
            formatDate(s.workDate), formatTime(s.checkInAt, timezone), formatTime(s.checkOutAt, timezone), formatDuration(totals.breakMs),
            sessionStatus(s) === "needs_correction" ? "–" : formatDuration(totals.workedMs), <StatusTag key="s" value={sessionStatus(s)} />,
            ...(action ? [action(s)] : []),
          ],
        };
      })}
    />
  );
}

const KIND_TONE = { present: "good", absent: "bad", on_leave: "info", holiday: "muted", weekly_off: "muted", upcoming: "muted", needs_correction: "bad" } as const;

export function DayTable({ days, timezone }: { days: (DaySummary & { userId?: string; name?: string })[]; timezone: string }) {
  const named = days.some((d) => d.name);
  return (
    <DataTable
      head={["Date", ...(named ? ["Employee"] : []), "Day", "First check in", "Last check out", "Worked", "Break", "Notes"]}
      empty="There is no attendance in this period."
      rows={days.map((d) => ({
        key: `${d.userId}${d.date}`,
        cells: [
          formatDate(d.date), ...(named ? [d.name] : []), <Tag key="k" tone={KIND_TONE[d.kind]}>{DAY_LABELS[d.kind]}</Tag>,
          formatTime(d.firstCheckIn, timezone), formatTime(d.lastCheckOut, timezone), formatDuration(d.workedMs), formatDuration(d.breakMs),
          <span key="f" className="flex gap-1">{d.late && <Tag tone="warn">Late</Tag>}{d.earlyExit && <Tag tone="warn">Early exit</Tag>}{d.leave && d.leave !== "full" && <Tag tone="info">Half-day leave</Tag>}{d.holiday}</span>,
        ],
      }))}
    />
  );
}

const range = (from: Date, to: Date | null, tz: string) => `${formatDateTime(from, tz)} to ${to ? formatTime(to, tz) : "no check-out"}`;

export function CorrectionList({ items, timezone, mode }: { items: Awaited<ReturnType<typeof corrections>>; timezone: string; mode: "own" | "decide" | "view" }) {
  return (
    <DataTable
      head={[...(mode === "own" ? [] : ["Employee"]), "Recorded", "Requested", "Breaks", "Reason", "Status", ...(mode === "view" ? [] : [""])]}
      empty={mode === "decide" ? "No requests are waiting." : "There are no correction requests."}
      rows={items.map(({ request: r, name, session }) => ({
        key: r.id,
        cells: [
          ...(mode === "own" ? [] : [name]),
          r.status === "approved" ? "See history" : session ? range(session.checkInAt, session.checkOutAt, timezone) : "No session",
          range(r.proposedCheckInAt, r.proposedCheckOutAt, timezone),
          (r.proposedBreaks ?? []).map((b) => `${formatTime(new Date(b.startAt), timezone)}–${formatTime(new Date(b.endAt), timezone)}`).join(", ") || "None",
          <span key="r" className="block max-w-64 whitespace-normal">{r.reason}{r.decisionNote && <span className="block text-muted-foreground">Reply: {r.decisionNote}</span>}</span>,
          <StatusTag key="s" value={r.status} />,
          ...(mode === "own" ? [r.status === "pending" && <ActionButton key="c" action={cancelCorrectionAction} values={{ id: r.id }} variant="outline" size="sm">Cancel</ActionButton>] : []),
          ...(mode === "decide" ? [
            <span key="d" className="flex gap-2">
              <ActionButton action={decideCorrectionAction} values={{ id: r.id, decision: "approved" }} size="sm">Approve</ActionButton>
              <FormDialog trigger="Reject" title={`Reject ${name}'s request`}>
                <ActionForm action={decideCorrectionAction} submit="Reject" variant="destructive">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="rejected" />
                  <TextField label="Reason" name="note" required maxLength={500} />
                </ActionForm>
              </FormDialog>
            </span>,
          ] : []),
        ],
      }))}
    />
  );
}

type Recorded = { checkInAt: string; checkOutAt: string | null; breaks: unknown[] } | null;
const recorded = (value: unknown, tz: string) => {
  const v = value as Recorded;
  return v ? `${range(new Date(v.checkInAt), v.checkOutAt ? new Date(v.checkOutAt) : null, tz)}, ${v.breaks.length} break(s)` : "No session";
};

export function ChangeHistory({ items, timezone, names }: { items: Awaited<ReturnType<typeof attendanceHistory>>; timezone: string; names: Map<string, string> }) {
  return (
    <DataTable
      head={["Changed", "Employee", "Before", "After", "Reason", "By"]} empty="No attendance has been corrected."
      rows={items.map(({ change: c, name }) => ({
        key: c.id,
        cells: [
          formatDateTime(c.changedAt, timezone), name, recorded(c.oldValue, timezone), recorded(c.newValue, timezone),
          <span key="r" className="block max-w-64 whitespace-normal">{c.reason}</span>, names.get(c.changedBy) ?? "Admin",
        ],
      }))}
    />
  );
}

export function LoginHistory({ items, timezone }: { items: Awaited<ReturnType<typeof loginHistory>>; timezone: string }) {
  return (
    <DataTable
      head={["Time", "Name", "Event", "Address"]} empty="Nobody has signed in yet."
      rows={items.map((e) => ({ key: e.id, cells: [formatDateTime(e.at, timezone), e.name, e.type === "login" ? "Signed in" : "Signed out", e.ipAddress ?? "–"] }))}
    />
  );
}
