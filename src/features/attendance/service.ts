import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import {
  attendanceChanges, authEvents, breaks, companySettings, correctionRequests, departments, holidays, leaveRequests,
  profiles, shiftSettings, tasks, teams, workSessions,
} from "@/db/schema";
import { UserError } from "@/lib/errors";
import { datesBetween, formatDuration, formatTime, fromLocal, startOfMonth, startOfWeek, toLocalDate } from "@/lib/time";
import { timeSince } from "../tasks/service";
import { type DayPart, type DaySummary, sessionStatus, sessionTotals, shiftFor, shiftLengthMs, summariseDay, type WorkSession, type WorkStatus } from "./summary";

/** Runs a query once per transaction, for values that several functions of one page need. */
function oncePerTx<T>(load: (tx: Tx) => Promise<T>) {
  const results = new WeakMap<Tx, Promise<T>>();
  return (tx: Tx) => {
    let result = results.get(tx);
    if (!result) results.set(tx, (result = load(tx)));
    return result;
  };
}

/** The database clock. Never use the browser's or the app server's. */
export const clock = oncePerTx(async (tx) => {
  const { rows } = await tx.execute<{ now: string }>(sql`select clock_timestamp()::text as now`);
  const [settings] = await tx.select().from(companySettings);
  if (!rows[0] || !settings) throw new Error("Company settings are missing");
  const now = new Date(rows[0].now);
  return { now, timezone: settings.timezone, today: toLocalDate(now, settings.timezone) };
});

const allShifts = oncePerTx(async (tx) => tx.select().from(shiftSettings));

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
  // The database sets the time and allows one open session per person.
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

/** Sessions without a check-out that nobody has corrected yet. */
export async function forgottenCheckOuts(tx: Tx) {
  return withBreaks(tx, await tx.select().from(workSessions).where(and(isNull(workSessions.checkOutAt), isNotNull(workSessions.flaggedAt))).orderBy(desc(workSessions.checkInAt)).limit(50));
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
    ne(profiles.role, "admin"),
    f.departmentId ? sql`(${teams.departmentId} = ${f.departmentId} or exists (select 1 from team_managers m join teams mt on mt.id = m.team_id
      where m.manager_id = ${profiles.userId} and mt.department_id = ${f.departmentId}))` : undefined,
    f.teamId ? sql`(${profiles.teamId} = ${f.teamId} or exists (select 1 from team_managers m where m.manager_id = ${profiles.userId} and m.team_id = ${f.teamId}))` : undefined,
    f.userId ? eq(profiles.userId, f.userId) : undefined,
  );

/** A manager belongs to no team, so the teams they manage are shown instead. */
const teamLabel = sql<string>`coalesce(${teams.name}, (select string_agg(mt.name, ', ' order by mt.name)
  from team_managers m join teams mt on mt.id = m.team_id where m.manager_id = ${profiles.userId}), '–')`;
const departmentLabel = sql<string>`coalesce(${departments.name}, (select string_agg(distinct md.name, ', ')
  from team_managers m join teams mt on mt.id = m.team_id join departments md on md.id = mt.department_id where m.manager_id = ${profiles.userId}), '–')`;

/** Everyone who checks in: employees and managers. */
export async function staff(tx: Tx, filter: PeopleFilter = {}, includeInactive = false) {
  return tx
    .select({
      id: profiles.userId, name: profiles.name, role: profiles.role, email: profiles.email, phone: profiles.phone, teamId: profiles.teamId, team: teamLabel, department: departmentLabel,
      joiningDate: profiles.joiningDate, createdAt: profiles.createdAt, deactivatedAt: profiles.deactivatedAt,
    })
    .from(profiles)
    .leftJoin(teams, eq(teams.id, profiles.teamId))
    .leftJoin(departments, eq(departments.id, teams.departmentId))
    .where(and(peopleWhere(filter), includeInactive ? undefined : isNull(profiles.deactivatedAt)))
    .orderBy(desc(eq(profiles.role, "manager")), asc(departments.name), asc(teams.name), asc(profiles.name));
}

/** One summary per person and day, for the people the current user may see. */
export async function attendanceDays(tx: Tx, from: string, to: string, filter: PeopleFilter = {}) {
  const { now, timezone, today } = await clock(tx);
  const last = to < today ? to : today;
  if (from > last) return [];
  const people = await staff(tx, filter, true);
  const sessions = Map.groupBy(await sessionsBetween(tx, from, last, filter.userId), (s) => s.userId);
  const leave = Map.groupBy(await approvedLeaveBetween(tx, from, last, filter.userId), (l) => l.userId);
  const shifts = await allShifts(tx);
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

export type TaskToday = { id: string; title: string; status: "todo" | "in_progress" | "completed"; ms: number; running: boolean };

/** What each person worked on today, and what they still have to do today. */
async function tasksToday(tx: Tx, userIds: string[], checkIns: Map<string, Date>, midnight: Date, today: string): Promise<Map<string, TaskToday[]>> {
  if (userIds.length === 0) return new Map();
  const entries = await timeSince(tx, midnight, userIds);
  // Work that began before midnight still belongs to the open session.
  for (const [id, at] of checkIns) {
    if (at < midnight && userIds.includes(id)) entries.push(...(await timeSince(tx, at, [id])));
  }
  const time = new Map(entries.map((t) => [t.userId + t.taskId, t]));
  const worked = [...new Set([...time.values()].map((t) => t.taskId))];
  const rows = await tx.select({ id: tasks.id, title: tasks.title, status: tasks.status, assigneeId: tasks.assigneeId }).from(tasks)
    .where(or(
      worked.length > 0 ? inArray(tasks.id, worked) : undefined,
      and(inArray(tasks.assigneeId, userIds), isNull(tasks.archivedAt), or(eq(tasks.status, "in_progress"), and(eq(tasks.status, "todo"), lte(tasks.dueDate, today)))),
    )).orderBy(asc(tasks.createdAt));
  const result = new Map<string, TaskToday[]>();
  for (const id of userIds) {
    const own = rows.flatMap(({ assigneeId, ...task }) => {
      const t = time.get(id + task.id);
      return t || (assigneeId === id && task.status !== "completed") ? [{ ...task, ms: t?.ms ?? 0, running: t?.running ?? false }] : [];
    });
    result.set(id, own.toSorted((a, b) => Number(b.running) - Number(a.running) || b.ms - a.ms));
  }
  return result;
}

/** Everyone the current user may see, with what they are doing now. */
export async function liveBoard(tx: Tx, filter: PeopleFilter = {}) {
  await flagStaleSessions(tx);
  const { now, timezone, today } = await clock(tx);
  const people = await staff(tx, filter);
  // Includes sessions that started yesterday and are still open.
  const rows = await tx.select().from(workSessions).where(or(eq(workSessions.workDate, today), isOpen)).orderBy(asc(workSessions.checkInAt));
  const sessions = Map.groupBy(await withBreaks(tx, rows), (s) => s.userId);
  const leave = Map.groupBy(await approvedLeaveBetween(tx, today, today), (l) => l.userId);
  const todays = await tasksToday(tx, people.map((p) => p.id), new Map([...sessions].map(([id, own]) => [id, own[0]!.checkInAt])), fromLocal(today, "00:00", timezone), today);
  const board = people.map((person) => {
    const own = sessions.get(person.id) ?? [];
    const day = summariseDay({ date: today, today, sessions: own, shifts: [], timezone, now });
    const latest = own.at(-1);
    let status: LiveStatus = latest ? sessionStatus(latest) : "not_checked_in";
    if (!latest && leaveOn(today, leave.get(person.id) ?? [])) status = "on_leave";
    return {
      ...person, status, checkInAt: day.firstCheckIn, checkOutAt: latest?.checkOutAt ?? null, workedMs: day.workedMs, breakMs: day.breakMs,
      breakCount: own.reduce((n, s) => n + s.breaks.length, 0), tasks: todays.get(person.id) ?? [],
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

export async function corrections(tx: Tx, options: { userId?: string; exceptUserId?: string; pendingOnly?: boolean } = {}) {
  return tx
    .select({ request: correctionRequests, name: profiles.name, session: workSessions })
    .from(correctionRequests)
    .innerJoin(profiles, eq(profiles.userId, correctionRequests.userId))
    .leftJoin(workSessions, eq(workSessions.id, correctionRequests.sessionId))
    .where(and(options.userId ? eq(correctionRequests.userId, options.userId) : undefined, options.exceptUserId ? ne(correctionRequests.userId, options.exceptUserId) : undefined, options.pendingOnly ? eq(correctionRequests.status, "pending") : undefined))
    .orderBy(desc(correctionRequests.createdAt)).limit(100);
}

export async function attendanceHistory(tx: Tx) {
  return tx
    .select({ change: attendanceChanges, name: profiles.name })
    .from(attendanceChanges).innerJoin(profiles, eq(profiles.userId, attendanceChanges.userId))
    .orderBy(desc(attendanceChanges.changedAt)).limit(100);
}

export async function loginHistory(tx: Tx, limit = 100, userId?: string) {
  return tx
    .select({ id: authEvents.id, name: profiles.name, type: authEvents.type, at: authEvents.createdAt, ipAddress: authEvents.ipAddress })
    .from(authEvents).innerJoin(profiles, eq(profiles.userId, authEvents.userId))
    .where(userId ? eq(authEvents.userId, userId) : undefined)
    .orderBy(desc(authEvents.createdAt)).limit(limit);
}

/** What the page frame shows: today's check-in and check-out, and whether to remind the user to check in. */
export async function workState(tx: Tx, userId: string) {
  const { now, today, timezone } = await clock(tx);
  const rows = await tx.select().from(workSessions).where(and(eq(workSessions.userId, userId), or(eq(workSessions.workDate, today), isOpen))).orderBy(asc(workSessions.checkInAt));
  const sessions = await withBreaks(tx, rows);
  const open = sessions.find((s) => !s.checkOutAt && !s.flaggedAt);
  const worked = formatDuration(sessions.reduce((sum, s) => sum + sessionTotals(s, now).workedMs, 0));
  let remind = false;
  if (sessions.length === 0) {
    const day = summariseDay({
      date: today, today, sessions, timezone, now, shifts: await allShifts(tx),
      leave: leaveOn(today, await approvedLeaveBetween(tx, today, today, userId)),
      holiday: (await tx.select().from(holidays).where(eq(holidays.date, today)))[0]?.name,
    });
    remind = day.kind === "upcoming"; // not on a day off or on leave
  }
  const last = open ? null : sessions.at(-1)?.checkOutAt;
  return { checkedInAt: open ? formatTime(open.checkInAt, timezone) : null, checkedOutAt: last ? formatTime(last, timezone) : null, time: formatTime(now, timezone), worked, remind };
}

export type WorkState = Awaited<ReturnType<typeof workState>>;

/** The user's own day, week and month, for their first page. */
export async function myDay(tx: Tx, userId: string) {
  await flagStaleSessions(tx);
  const { now, timezone, today } = await clock(tx);
  const week = startOfWeek(today);
  const month = startOfMonth(today);
  const days = await attendanceDays(tx, week < month ? week : month, today, { userId });
  const open = await openSession(tx, userId);
  const sessions = await sessionsBetween(tx, today, today, userId);
  // A session that began before midnight is still today's work.
  if (open && open.workDate !== today) sessions.unshift({ ...open, userId });
  const shift = shiftFor(today, await allShifts(tx));
  const totals = sessions.map((s) => sessionTotals(s, now));
  const latest = sessions.at(-1);
  const status: WorkStatus = open ? sessionStatus(open) : latest?.checkOutAt ? "checked_out" : "not_checked_in";
  return {
    now, timezone, today, sessions,
    clock: {
      status, loadedAt: now.toISOString(), shiftMs: shift ? shiftLengthMs(shift) : 0,
      workedMs: totals.reduce((n, t) => n + t.workedMs, 0), breakMs: totals.reduce((n, t) => n + t.breakMs, 0),
      checkedInAt: sessions[0] ? formatTime(sessions[0].checkInAt, timezone) : null,
      checkedOutAt: !open && latest?.checkOutAt ? formatTime(latest.checkOutAt, timezone) : null,
    },
    week: totalsOf(days.filter((d) => d.date >= week)), month: totalsOf(days.filter((d) => d.date >= month)),
    flagged: days.filter((d) => d.kind === "needs_correction").map((d) => d.date),
  };
}

export const totalsOf = (days: DaySummary[]) => ({
  workedMs: days.reduce((n, d) => n + d.workedMs, 0), present: days.filter((d) => d.kind === "present").length,
  late: days.filter((d) => d.late).length, absent: days.filter((d) => d.kind === "absent").length,
});
