import { addDays, fromLocal, isoWeekday } from "@/lib/time";

export type Break = { startAt: Date; endAt: Date | null };
export type WorkSession = {
  id: string;
  workDate: string;
  checkInAt: Date;
  checkOutAt: Date | null;
  flaggedAt: Date | null;
  breaks: Break[];
};
export type Shift = { effectiveFrom: string; startTime: string; endTime: string; graceMinutes: number; weeklyOffDays: number[] };
export type DayPart = "full" | "first_half" | "second_half";

export type WorkStatus = "working" | "on_break" | "checked_out" | "not_checked_in" | "needs_correction";

/** Forgotten check-outs count as zero until they are corrected. */
export function sessionTotals(session: WorkSession, now: Date) {
  if (!session.checkOutAt && session.flaggedAt) return { workedMs: 0, breakMs: 0 };
  const end = (session.checkOutAt ?? now).getTime();
  const breakMs = session.breaks.reduce((sum, b) => sum + Math.max(0, (b.endAt?.getTime() ?? end) - b.startAt.getTime()), 0);
  return { workedMs: Math.max(0, end - session.checkInAt.getTime() - breakMs), breakMs };
}

export function sessionStatus(session: WorkSession): WorkStatus {
  if (session.checkOutAt) return "checked_out";
  if (session.flaggedAt) return "needs_correction";
  return session.breaks.some((b) => !b.endAt) ? "on_break" : "working";
}

export const shiftFor = (date: string, shifts: Shift[]): Shift | undefined =>
  shifts.filter((s) => s.effectiveFrom <= date).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];

/** From start to end, including breaks. A night shift ends on the next day. */
export function shiftLengthMs({ startTime, endTime }: Pick<Shift, "startTime" | "endTime">): number {
  const length = Date.parse(`1970-01-01T${endTime}Z`) - Date.parse(`1970-01-01T${startTime}Z`);
  return length > 0 ? length : length + 86_400_000;
}

export type DayInput = {
  date: string;
  today: string;
  sessions: WorkSession[];
  shifts: Shift[];
  timezone: string;
  now: Date;
  leave?: DayPart;
  holiday?: string;
};

export type DayKind = "present" | "absent" | "on_leave" | "holiday" | "weekly_off" | "upcoming" | "needs_correction";

export function summariseDay({ date, today, sessions, shifts, timezone, now, leave, holiday }: DayInput) {
  const ordered = [...sessions].sort((a, b) => a.checkInAt.getTime() - b.checkInAt.getTime());
  let workedMs = 0;
  let breakMs = 0;
  for (const session of ordered) {
    const totals = sessionTotals(session, now);
    workedMs += totals.workedMs;
    breakMs += totals.breakMs;
  }
  const first = ordered[0];
  const last = ordered.at(-1);
  const shift = shiftFor(date, shifts);
  const dayOff = holiday !== undefined || (shift?.weeklyOffDays.includes(isoWeekday(date)) ?? false);
  const needsCorrection = ordered.some((s) => sessionStatus(s) === "needs_correction");

  let late = false;
  let earlyExit = false;
  if (shift && first && last && !dayOff && leave !== "full") {
    const starts = fromLocal(date, shift.startTime, timezone).getTime() + shift.graceMinutes * 60_000;
    const endDate = shift.endTime <= shift.startTime ? addDays(date, 1) : date; // a night shift
    const ends = fromLocal(endDate, shift.endTime, timezone).getTime();
    late = leave !== "first_half" && first.checkInAt.getTime() > starts;
    earlyExit = leave !== "second_half" && last.checkOutAt !== null && last.checkOutAt.getTime() < ends;
  }

  let kind: DayKind;
  if (needsCorrection) kind = "needs_correction";
  else if (first) kind = "present";
  else if (leave === "full") kind = "on_leave";
  else if (holiday !== undefined) kind = "holiday";
  else if (dayOff) kind = "weekly_off";
  else if (date >= today) kind = "upcoming";
  else kind = leave ? "on_leave" : "absent";

  return {
    date, kind, workedMs, breakMs, late, earlyExit, leave, holiday,
    firstCheckIn: first?.checkInAt ?? null,
    lastCheckOut: last?.checkOutAt ?? null,
    sessions: ordered.length,
  };
}

export type DaySummary = ReturnType<typeof summariseDay>;
