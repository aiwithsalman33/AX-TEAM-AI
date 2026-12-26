import { describe, expect, it } from "vitest";
import { sessionTotals, summariseDay, type Shift, type WorkSession } from "@/features/attendance/summary";

const tz = "Asia/Kolkata";
const ist = (value: string) => new Date(`${value}:00+05:30`);
const session = (checkIn: string, checkOut: string | null, breaks: [string, string | null][] = [], flagged = false): WorkSession => ({
  id: checkIn, workDate: checkIn.slice(0, 10), checkInAt: ist(checkIn), checkOutAt: checkOut ? ist(checkOut) : null,
  flaggedAt: flagged ? ist("2026-03-03T12:00") : null,
  breaks: breaks.map(([s, e]) => ({ startAt: ist(s), endAt: e ? ist(e) : null })),
});
const shifts: Shift[] = [{ effectiveFrom: "2000-01-01", startTime: "09:30", endTime: "18:30", graceMinutes: 10, weeklyOffDays: [7] }];
const day = (sessions: WorkSession[], extra: Partial<Parameters<typeof summariseDay>[0]> = {}) =>
  summariseDay({ date: "2026-03-02", today: "2026-03-10", sessions, shifts, timezone: tz, now: ist("2026-03-10T12:00"), ...extra });
const h = (n: number) => n * 3_600_000;

describe("worked time", () => {
  it("subtracts every break", () => {
    const s = session("2026-03-02T09:00", "2026-03-02T18:00", [["2026-03-02T11:00", "2026-03-02T11:15"], ["2026-03-02T13:00", "2026-03-02T13:45"], ["2026-03-02T16:00", "2026-03-02T16:30"]]);
    expect(sessionTotals(s, new Date())).toEqual({ workedMs: h(7.5), breakMs: h(1.5) });
  });
  it("adds several sessions and works across midnight", () => {
    const d = day([
      session("2026-03-02T10:00", "2026-03-02T12:00"),
      session("2026-03-02T22:00", "2026-03-03T03:00", [["2026-03-02T23:45", "2026-03-03T00:15"]]),
    ]);
    expect(d.workedMs).toBe(h(6.5));
    expect(d.sessions).toBe(2);
  });
  it("freezes during an open break and continues after it", () => {
    const onBreak = session("2026-03-02T09:00", null, [["2026-03-02T11:00", null]]);
    expect(sessionTotals(onBreak, ist("2026-03-02T11:30")).workedMs).toBe(h(2));
    expect(sessionTotals(onBreak, ist("2026-03-02T12:00")).workedMs).toBe(h(2));
    const resumed = session("2026-03-02T09:00", null, [["2026-03-02T11:00", "2026-03-02T12:00"]]);
    expect(sessionTotals(resumed, ist("2026-03-02T13:00")).workedMs).toBe(h(3));
  });
  it("counts a forgotten check-out as zero until corrected", () => {
    const d = day([session("2026-03-02T09:00", null, [], true)]);
    expect([d.workedMs, d.kind]).toEqual([0, "needs_correction"]);
  });
});

describe("late and early", () => {
  it("applies the grace period to the minute", () => {
    expect(day([session("2026-03-02T09:40", "2026-03-02T18:30")])).toMatchObject({ late: false, earlyExit: false });
    expect(day([session("2026-03-02T09:41", "2026-03-02T18:29")])).toMatchObject({ late: true, earlyExit: true });
  });
  it("respects half-day leave and days off", () => {
    const s = [session("2026-03-02T14:00", "2026-03-02T15:00")];
    expect(day(s, { leave: "first_half" })).toMatchObject({ late: false, earlyExit: true });
    expect(day(s, { leave: "second_half" })).toMatchObject({ late: true, earlyExit: false });
    expect(day(s, { holiday: "Holi" })).toMatchObject({ late: false, earlyExit: false });
  });
  it("supports a night shift", () => {
    const night: Shift[] = [{ ...shifts[0]!, startTime: "22:00", endTime: "06:00" }];
    expect(day([session("2026-03-02T22:05", "2026-03-03T06:00")], { shifts: night })).toMatchObject({ late: false, earlyExit: false });
    expect(day([session("2026-03-02T22:05", "2026-03-03T05:00")], { shifts: night }).earlyExit).toBe(true);
  });
  it("uses the shift in force on that date", () => {
    const later: Shift = { ...shifts[0]!, effectiveFrom: "2026-03-03", startTime: "08:00" };
    expect(day([session("2026-03-02T09:30", "2026-03-02T18:30")], { shifts: [later, ...shifts] }).late).toBe(false);
  });
});

describe("days without attendance", () => {
  it.each([
    [{}, "absent"], [{ leave: "full" as const }, "on_leave"], [{ holiday: "Holi" }, "holiday"],
    [{ date: "2026-03-01" }, "weekly_off"], [{ date: "2026-03-10" }, "upcoming"],
  ])("%o is %s", (extra, kind) => expect(day([], extra).kind).toBe(kind));
});
