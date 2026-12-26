import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import {
  attendanceChanges, authEvents, breaks, companySettings, correctionRequests, departments, holidays, leaveRequests,
  profiles, shiftSettings, tasks, teams, workSessions,
} from "@/db/schema";
import { UserError } from "@/lib/errors";
import { datesBetween, toLocalDate } from "@/lib/time";
import { type DayPart, type DaySummary, sessionStatus, summariseDay, type WorkSession, type WorkStatus } from "./summary";

/** The database clock. Never use the browser's or the app server's. */
export async function clock(tx: Tx) {
  const { rows } = await tx.execute<{ now: string }>(sql`select clock_timestamp()::text as now`);
  const [settings] = await tx.select().from(companySettings);
  if (!rows[0] || !settings) throw new Error("Company settings are missing");
  const now = new Date(rows[0].now);
  return { now, timezone: settings.timezone, today: toLocalDate(now, settings.timezone) };
}

export async function flagStaleSessions(tx: Tx) {
  await tx.execute(sql`select app.flag_stale_sessions()`);
}

async function withBreaks(tx: Tx, rows: (typeof workSessions.$inferSelect)[]): Promise<(WorkSession & { userId: string })[]> {
  if (rows.length === 0) return [];
  const all = await tx.select().from(breaks).where(inArray(breaks.sessionId, rows.map((r) => r.id))).orderBy(asc(breaks.startAt));
  const bySession = Map.groupBy(all, (b) => b.sessionId);
  return rows.map((r) => ({ ...r, breaks: bySession.get(r.id) ?? [] }));
}

const isOpen = and(isNull(workSessions.checkOutAt), isNull(workSessions.flaggedAt));

export async function openSession(tx: Tx, userId: string) {
  const rows = await tx.select().from(workSessions).where(and(eq(workSessions.userId, userId), isOpen));
  return (await withBreaks(tx, rows))[0] ?? null;
}

export async function checkIn(tx: Tx, userId: string) {
  await flagStaleSessions(tx);
  // The database sets the time and allows one open session per employee.
  await tx.insert(workSessions).values({ userId, workDate: sql`current_date`, checkInAt: sql`now()` });
}

async function requireOpenSession(tx: Tx, userId: string) {
  const session = await openSession(tx, userId);
  if (!session) throw new UserError("You are not checked in.");
  return session;
}

export async function startBreak(tx: Tx, userId: string) {
  const session = await requireOpenSession(tx, userId);
  await tx.insert(breaks).values({ sessionId: session.id, startAt: sql`now()` });
}

export async function resumeWork(tx: Tx, userId: string) {
  const session = await requireOpenSession(tx, userId);
  const updated = await tx
    .update(breaks).set({ endAt: sql`now()` })
    .where(and(eq(breaks.sessionId, session.id), isNull(breaks.endAt)))
    .returning({ id: breaks.id });
  if (updated.length === 0) throw new UserError("You are not on a break.");
}

/** An open break is closed at the same moment by the database. */
export async function checkOut(tx: Tx, userId: string) {
  const session = await requireOpenSession(tx, userId);
  await tx.update(workSessions).set({ checkOutAt: sql`now()` }).where(eq(workSessions.id, session.id));
}

export async function sessionsBetween(tx: Tx, from: string, to: string, userId?: string) {
  const rows = await tx
    .select().from(workSessions)
    .where(and(gte(workSessions.workDate, from), lte(workSessions.workDate, to), userId ? eq(workSessions.userId, userId) : undefined))
    .orderBy(asc(workSessions.checkInAt));
  return withBreaks(tx, rows);
}

export async function approvedLeaveBetween(tx: Tx, from: string, to: string, userId?: string) {
  return tx
    .select({ userId: leaveRequests.userId, startDate: leaveRequests.startDate, endDate: leaveRequests.endDate, dayPart: leaveRequests.dayPart })
    .from(leaveRequests)
    .where(and(eq(leaveRequests.status, "approved"), lte(leaveRequests.startDate, to), gte(leaveRequests.endDate, from), userId ? eq(leaveRequests.userId, userId) : undefined));
}

/** Combines two half days on the same date into a full day. */
export function leaveOn(date: string, leave: { startDate: string; endDate: string; dayPart: DayPart }[]): DayPart | undefined {
  const found = leave.filter((l) => l.startDate <= date && l.endDate >= date);
  return found.length > 1 ? "full" : found[0]?.dayPart;
}

export type PeopleFilter = { departmentId?: string; teamId?: string; userId?: string };

const peopleWhere = (f: PeopleFilter) =>
  and(
    eq(profiles.role, "employee"),
    f.departmentId ? eq(teams.departmentId, f.departmentId) : undefined,
    f.teamId ? eq(profiles.teamId, f.teamId) : undefined,
    f.userId ? eq(profiles.userId, f.userId) : undefined,
  );

export async function employees(tx: Tx, filter: PeopleFilter = {}, includeInactive = false) {
  return tx
    .select({
      id: profiles.userId, name: profiles.name, teamId: profiles.teamId, team: teams.name, department: departments.name,
      joiningDate: profiles.joiningDate, createdAt: profiles.createdAt, deactivatedAt: profiles.deactivatedAt,
    })
    .from(profiles)
    .innerJoin(teams, eq(teams.id, profiles.teamId))
    .innerJoin(departments, eq(departments.id, teams.departmentId))
    .where(and(peopleWhere(filter), includeInactive ? undefined : isNull(profiles.deactivatedAt)))
    .orderBy(asc(departments.name), asc(teams.name), asc(profiles.name));
}

/** One summary per employee and day, for the people the current user may see. */
export async function attendanceDays(tx: Tx, from: string, to: string, filter: PeopleFilter = {}) {
  const { now, timezone, today } = await clock(tx);
  const last = to < today ? to : today;
  if (from > last) return [];
  const people = await employees(tx, filter, true);
  const sessions = Map.groupBy(await sessionsBetween(tx, from, last, filter.userId), (s) => s.userId);
  const leave = Map.groupBy(await approvedLeaveBetween(tx, from, last, filter.userId), (l) => l.userId);
  const shifts = await tx.select().from(shiftSettings);
  const holidayNames = new Map((await tx.select().from(holidays)).map((h) => [h.date, h.name]));
  const result: (DaySummary & { userId: string; name: string; team: string; department: string })[] = [];
  for (const person of people) {
    const byDate = Map.groupBy(sessions.get(person.id) ?? [], (s) => s.workDate);
    // Nobody is absent before their account existed, even if they joined the company earlier.
    const added = toLocalDate(person.createdAt, timezone);
    const since = added > person.joiningDate ? added : person.joiningDate;
    const until = person.deactivatedAt ? toLocalDate(person.deactivatedAt, timezone) : last;
    for (const date of datesBetween(from, last)) {
      const own = byDate.get(date) ?? [];
      if (own.length === 0 && (date < since || date > until)) continue;
      const day = summariseDay({
        date, today, sessions: own, shifts, timezone, now,
        leave: leaveOn(date, leave.get(person.id) ?? []), holiday: holidayNames.get(date),
      });
      result.push({ ...day, userId: person.id, name: person.name, team: person.team, department: person.department });
    }
  }
  return result;
}

export type LiveStatus = WorkStatus | "on_leave";

/** Everyone the current user may see, with what they are doing now. */
export async function liveBoard(tx: Tx, filter: PeopleFilter = {}) {
  await flagStaleSessions(tx);
  const { now, timezone, today } = await clock(tx);
  const people = await employees(tx, filter);
  // Includes sessions that started yesterday and are still open.
  const rows = await tx.select().from(workSessions).where(or(eq(workSessions.workDate, today), isOpen)).orderBy(asc(workSessions.checkInAt));
  const sessions = Map.groupBy(await withBreaks(tx, rows), (s) => s.userId);
  const leave = Map.groupBy(await approvedLeaveBetween(tx, today, today), (l) => l.userId);
  const current = await tx
    .select({ assigneeId: tasks.assigneeId, title: tasks.title })
    .from(tasks).where(and(eq(tasks.status, "in_progress"), isNull(tasks.archivedAt))).orderBy(asc(tasks.updatedAt));
  const taskOf = new Map(current.map((t) => [t.assigneeId, t.title]));
  const board = people.map((person) => {
    const own = sessions.get(person.id) ?? [];
    const day = summariseDay({ date: today, today, sessions: own, shifts: [], timezone, now });
    const latest = own.at(-1);
    let status: LiveStatus = latest ? sessionStatus(latest) : "not_checked_in";
    if (!latest && leaveOn(today, leave.get(person.id) ?? [])) status = "on_leave";
    return {
      ...person, status, checkInAt: day.firstCheckIn, workedMs: day.workedMs, breakMs: day.breakMs,
      currentTask: taskOf.get(person.id) ?? null,
    };
  });
  return { board, now, timezone, today };
}

export type LiveRow = Awaited<ReturnType<typeof liveBoard>>["board"][number];

export type CorrectionTimes = { checkInAt: Date; checkOutAt: Date; breaks: { startAt: Date; endAt: Date }[] };

const breaksJson = (times: CorrectionTimes) =>
  times.breaks.map((b) => ({ startAt: b.startAt.toISOString(), endAt: b.endAt.toISOString() }));

export async function requestCorrection(tx: Tx, userId: string, sessionId: string | null, times: CorrectionTimes, reason: string) {
  await tx.insert(correctionRequests).values({
    userId, sessionId, workDate: sql`current_date`, reason,
    proposedCheckInAt: times.checkInAt, proposedCheckOutAt: times.checkOutAt, proposedBreaks: breaksJson(times),
  });
}

/** Approving applies the times and records the old ones, in the same transaction. */
export async function decideCorrection(tx: Tx, id: string, decision: "approved" | "rejected" | "cancelled", note?: string) {
  const updated = await tx
    .update(correctionRequests).set({ status: decision, decisionNote: note })
    .where(eq(correctionRequests.id, id)).returning({ id: correctionRequests.id });
  if (updated.length === 0) throw new UserError("Request not found.");
}

export async function adminCorrect(tx: Tx, userId: string, sessionId: string | null, times: CorrectionTimes, reason: string) {
  await tx.execute(sql`select app.admin_correct_session(${userId}::uuid, ${sessionId}::uuid,
    ${times.checkInAt.toISOString()}::timestamptz, ${times.checkOutAt.toISOString()}::timestamptz,
    ${JSON.stringify(breaksJson(times))}::jsonb, ${reason})`);
}

export async function corrections(tx: Tx, options: { userId?: string; pendingOnly?: boolean } = {}) {
  return tx
    .select({ request: correctionRequests, name: profiles.name, session: workSessions })
    .from(correctionRequests)
    .innerJoin(profiles, eq(profiles.userId, correctionRequests.userId))
    .leftJoin(workSessions, eq(workSessions.id, correctionRequests.sessionId))
    .where(and(options.userId ? eq(correctionRequests.userId, options.userId) : undefined, options.pendingOnly ? eq(correctionRequests.status, "pending") : undefined))
    .orderBy(desc(correctionRequests.createdAt)).limit(100);
}

export async function attendanceHistory(tx: Tx) {
  return tx
    .select({ change: attendanceChanges, name: profiles.name })
    .from(attendanceChanges).innerJoin(profiles, eq(profiles.userId, attendanceChanges.userId))
    .orderBy(desc(attendanceChanges.changedAt)).limit(100);
}

export async function loginHistory(tx: Tx, limit = 100) {
  return tx
    .select({ id: authEvents.id, name: profiles.name, type: authEvents.type, at: authEvents.createdAt, ipAddress: authEvents.ipAddress })
    .from(authEvents).innerJoin(profiles, eq(profiles.userId, authEvents.userId))
    .orderBy(desc(authEvents.createdAt)).limit(limit);
}
