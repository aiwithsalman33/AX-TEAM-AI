import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { leaveAccounts, leaveLedger, leaveRequestDays, leaveRequests, leaveTypes, profiles, teams } from "@/db/schema";
import { UserError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/session";
import { addDays } from "@/lib/time";
import type { DayPart } from "../attendance/summary";

export type LeaveStatus = typeof leaveRequests.$inferSelect.status;
export type LeaveInput = {
  leaveTypeId: string; startDate: string; endDate: string; dayPart: DayPart; reason: string; certificateUrl?: string;
};

/** Notice, balance, certificate, overlap and day counting are checked by the database. */
export async function applyForLeave(tx: Tx, userId: string, input: LeaveInput) {
  const [row] = await tx.insert(leaveRequests).values({ userId, ...input }).returning({ id: leaveRequests.id });
  return row!.id;
}

export async function currentLeaveYear(tx: Tx): Promise<number> {
  const { rows } = await tx.execute<{ year: number }>(sql`select app.leave_year_of(app.today()) as year`);
  return rows[0]!.year;
}

/** Balances of one user for a leave year. Types without a limit show days used only. */
export async function balances(tx: Tx, userId: string, year: number) {
  await openAccounts(tx);
  const types = await tx.select().from(leaveTypes).where(isNull(leaveTypes.archivedAt)).orderBy(asc(leaveTypes.name));
  const totals = await tx
    .select({ typeId: leaveAccounts.leaveTypeId, balance: sql<number>`sum(${leaveLedger.amount})::float` })
    .from(leaveAccounts).innerJoin(leaveLedger, eq(leaveLedger.accountId, leaveAccounts.id))
    .where(and(eq(leaveAccounts.userId, userId), eq(leaveAccounts.leaveYear, year)))
    .groupBy(leaveAccounts.leaveTypeId);
  const days = await tx
    .select({ typeId: leaveRequests.leaveTypeId, status: leaveRequests.status, days: sql<number>`sum(${leaveRequestDays.amount})::float` })
    .from(leaveRequests).innerJoin(leaveRequestDays, eq(leaveRequestDays.leaveRequestId, leaveRequests.id))
    .where(and(eq(leaveRequests.userId, userId), eq(leaveRequestDays.leaveYear, year), inArray(leaveRequests.status, ["pending", "approved"])))
    .groupBy(leaveRequests.leaveTypeId, leaveRequests.status);
  const daysOf = (typeId: string, status: string) => days.find((d) => d.typeId === typeId && d.status === status)?.days ?? 0;
  return types.map((type) => ({
    type,
    balance: type.daysPerYear === null ? null : (totals.find((t) => t.typeId === type.id)?.balance ?? 0),
    used: daysOf(type.id, "approved"),
    pending: daysOf(type.id, "pending"),
  }));
}

/** Opens missing leave accounts for the current leave year. */
export const openAccounts = (tx: Tx) => tx.execute(sql`select app.ensure_leave_accounts()`);

/** Days left and used per person and type, for everyone the current user may see. */
export async function allBalances(tx: Tx, year: number) {
  await openAccounts(tx);
  const types = await tx.select({ id: leaveTypes.id, name: leaveTypes.name }).from(leaveTypes).where(isNull(leaveTypes.archivedAt)).orderBy(asc(leaveTypes.name));
  const people = await tx
    .select({ id: profiles.userId, name: profiles.name, role: profiles.role, team: teams.name })
    .from(profiles).leftJoin(teams, eq(teams.id, profiles.teamId))
    .where(and(ne(profiles.role, "admin"), isNull(profiles.deactivatedAt))).orderBy(asc(profiles.name));
  const left = await tx
    .select({ userId: leaveAccounts.userId, typeId: leaveAccounts.leaveTypeId, days: sql<number>`sum(${leaveLedger.amount})::float` })
    .from(leaveAccounts).innerJoin(leaveLedger, eq(leaveLedger.accountId, leaveAccounts.id))
    .where(eq(leaveAccounts.leaveYear, year)).groupBy(leaveAccounts.userId, leaveAccounts.leaveTypeId);
  const used = await tx
    .select({ userId: leaveRequests.userId, typeId: leaveRequests.leaveTypeId, days: sql<number>`sum(${leaveRequestDays.amount})::float` })
    .from(leaveRequests).innerJoin(leaveRequestDays, eq(leaveRequestDays.leaveRequestId, leaveRequests.id))
    .where(and(eq(leaveRequestDays.leaveYear, year), eq(leaveRequests.status, "approved"))).groupBy(leaveRequests.userId, leaveRequests.leaveTypeId);
  const key = (r: { userId: string; typeId: string }) => r.userId + r.typeId;
  const leftBy = new Map(left.map((r) => [key(r), r.days]));
  const usedBy = new Map(used.map((r) => [key(r), r.days]));
  return {
    types,
    people: people.map((p) => ({ ...p, days: types.map((t) => ({ left: leftBy.get(p.id + t.id) ?? null, used: usedBy.get(p.id + t.id) ?? 0 })) })),
  };
}

/** What a request would cost, shown before it is submitted. */
export async function previewLeave(tx: Tx, userId: string, input: Pick<LeaveInput, "leaveTypeId" | "startDate" | "endDate" | "dayPart">) {
  if (input.endDate < input.startDate) throw new UserError("The end date must not be before the start date.");
  const { rows } = await tx.execute<{ leave_year: number; days: number }>(sql`
    select leave_year, sum(amount)::float as days
    from app.leave_days(${input.startDate}::date, ${input.endDate}::date, ${input.dayPart}::public.day_part)
    group by 1 order by 1`);
  const days = rows.reduce((sum, r) => sum + r.days, 0);
  const year = rows[0]?.leave_year ?? (await currentLeaveYear(tx));
  const found = (await balances(tx, userId, year)).find((b) => b.type.id === input.leaveTypeId);
  const isCurrentYear = year === (await currentLeaveYear(tx));
  // Next year's account opens with the first request, so its balance is not known yet.
  const available = found && found.balance !== null && isCurrentYear ? found.balance - found.pending : null;
  const needsCertificate = found?.type.certificateAfterDays != null && days > found.type.certificateAfterDays;
  return { days, available, needsCertificate };
}

export async function cancelLeave(tx: Tx, userId: string, id: string): Promise<"cancelled" | "requested"> {
  const [request] = await tx.select().from(leaveRequests).where(and(eq(leaveRequests.id, id), eq(leaveRequests.userId, userId)));
  if (!request) throw new UserError("Request not found.");
  if (request.status === "pending") {
    await tx.update(leaveRequests).set({ status: "cancelled" }).where(eq(leaveRequests.id, id));
    return "cancelled";
  }
  if (request.status !== "approved" || request.cancellationRequestedAt) throw new UserError("This request cannot be cancelled.");
  await tx.update(leaveRequests).set({ cancellationRequestedAt: sql`now()` }).where(eq(leaveRequests.id, id));
  return "requested";
}

async function changeStatus(tx: Tx, id: string, values: Partial<typeof leaveRequests.$inferInsert>) {
  const updated = await tx.update(leaveRequests).set(values).where(eq(leaveRequests.id, id)).returning({ id: leaveRequests.id });
  if (updated.length === 0) throw new UserError("Request not found.");
}

export const decideLeave = (tx: Tx, id: string, status: "approved" | "rejected", note?: string) =>
  changeStatus(tx, id, { status, decisionNote: note ?? null, isOverride: false });

export const decideCancellation = (tx: Tx, id: string, accept: boolean) =>
  changeStatus(tx, id, accept
    ? { status: "cancelled", isOverride: false }
    : { cancellationRequestedAt: null, isOverride: false });

export const overrideLeave = (tx: Tx, id: string, status: "approved" | "rejected" | "cancelled", reason: string) =>
  changeStatus(tx, id, { status, decisionNote: reason, isOverride: true });

const requestColumns = {
  request: leaveRequests, name: profiles.name, role: profiles.role, team: teams.name, type: leaveTypes.name,
  decidedBy: sql<string | null>`app.leave_decider(${leaveRequests.id})`,
  days: sql<number>`(select coalesce(sum(d.amount), 0)::float from ${leaveRequestDays} d where d.leave_request_id = ${leaveRequests.id})`,
};

export async function listLeave(tx: Tx, options: { userId?: string; from?: string; to?: string; departmentId?: string; teamId?: string; status?: LeaveStatus; limit?: number } = {}) {
  return tx
    .select(requestColumns).from(leaveRequests)
    .innerJoin(profiles, eq(profiles.userId, leaveRequests.userId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .leftJoin(teams, eq(teams.id, profiles.teamId))
    .where(and(
      options.userId ? eq(leaveRequests.userId, options.userId) : undefined,
      options.from ? gte(leaveRequests.endDate, options.from) : undefined,
      options.to ? lte(leaveRequests.startDate, options.to) : undefined,
      options.status ? eq(leaveRequests.status, options.status) : undefined,
      options.teamId ? eq(profiles.teamId, options.teamId) : undefined,
      options.departmentId ? eq(teams.departmentId, options.departmentId) : undefined,
    ))
    .orderBy(desc(leaveRequests.startDate)).limit(options.limit ?? 5000);
}

/** Requests waiting for the current user, each with teammates who are away on the same dates. */
export async function leaveToDecide(tx: Tx, user: CurrentUser) {
  const rows = await tx
    .select({ ...requestColumns, teamId: profiles.teamId, hasManager: sql<boolean>`app.has_active_manager(${leaveRequests.userId})` })
    .from(leaveRequests)
    .innerJoin(profiles, eq(profiles.userId, leaveRequests.userId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .leftJoin(teams, eq(teams.id, profiles.teamId))
    .where(and(
      ne(leaveRequests.userId, user.id),
      sql`(${leaveRequests.status} = 'pending' or (${leaveRequests.status} = 'approved' and ${leaveRequests.cancellationRequestedAt} is not null))`,
    ))
    .orderBy(asc(leaveRequests.startDate));
  const others = await tx
    .select({ id: leaveRequests.id, teamId: profiles.teamId, name: profiles.name, startDate: leaveRequests.startDate, endDate: leaveRequests.endDate })
    .from(leaveRequests).innerJoin(profiles, eq(profiles.userId, leaveRequests.userId))
    .where(inArray(leaveRequests.status, ["pending", "approved"]));
  return rows.map((row) => ({
    ...row,
    overlaps: [...new Set(others
      .filter((o) => row.teamId && o.teamId === row.teamId && o.id !== row.request.id
        && o.startDate <= row.request.endDate && o.endDate >= row.request.startDate)
      .map((o) => o.name))],
  }));
}

/** Requests that wait for this manager or admin, by page, for the numbers in the menu. */
export async function waitingFor(tx: Tx, user: CurrentUser): Promise<Record<string, number>> {
  const admin = user.role === "admin";
  const { rows } = await tx.execute<{ leave: number; attendance: number; users: number }>(sql`select
    (select count(*) from leave_requests r where r.user_id <> ${user.id}::uuid
      and (r.status = 'pending' or (r.status = 'approved' and r.cancellation_requested_at is not null))
      ${admin ? sql`and not app.has_active_manager(r.user_id)` : sql``})::int as leave,
    (select count(*) from correction_requests c where c.status = 'pending' and c.user_id <> ${user.id}::uuid)::int as attendance,
    ${admin ? sql`(select count(*) from app.signup_requests())::int` : sql`0`} as users`);
  const { leave, attendance, users } = rows[0]!;
  return { "/leave": leave, "/attendance": attendance, "/users": users };
}

export type LeaveToDecide = Awaited<ReturnType<typeof leaveToDecide>>[number];

/** Approved leave from today to a week ahead. */
export const awaySoon = (tx: Tx, today: string) => listLeave(tx, { status: "approved", from: today, to: addDays(today, 7) });

/** Approved and pending leave by day, for the team calendar. */
export async function leaveCalendar(tx: Tx, from: string, to: string) {
  return tx
    .select({ date: leaveRequestDays.date, amount: leaveRequestDays.amount, status: leaveRequests.status, name: profiles.name, team: teams.name })
    .from(leaveRequestDays)
    .innerJoin(leaveRequests, eq(leaveRequests.id, leaveRequestDays.leaveRequestId))
    .innerJoin(profiles, eq(profiles.userId, leaveRequests.userId))
    .leftJoin(teams, eq(teams.id, profiles.teamId)) // managers have no team
    .where(and(gte(leaveRequestDays.date, from), lte(leaveRequestDays.date, to), inArray(leaveRequests.status, ["pending", "approved"])))
    .orderBy(asc(leaveRequestDays.date), asc(profiles.name));
}

export async function adjustBalance(tx: Tx, input: { userId: string; leaveTypeId: string; year: number; amount: number; note: string }) {
  await tx.execute(sql`select app.adjust_leave_balance(${input.userId}::uuid, ${input.leaveTypeId}::uuid, ${input.year}::int, ${input.amount}::numeric, ${input.note})`);
}
