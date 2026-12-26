import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { profiles } from "./people";
import { driveUrl } from "./shared";

export const leaveStatus = pgEnum("leave_status", ["pending", "approved", "rejected", "cancelled"]);
export const dayPart = pgEnum("day_part", ["full", "first_half", "second_half"]);
export const ledgerKind = pgEnum("ledger_kind", ["annual_credit", "carry_forward", "leave_debit", "leave_reversal", "adjustment"]);

const days = () => numeric({ precision: 6, scale: 2, mode: "number" });

export const leaveTypes = pgTable(
  "leave_types",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull().unique(),
    /** Null means no limit (loss of pay). */
    daysPerYear: days(),
    noticeDays: integer().notNull().default(0),
    /** Zero means no carry forward. */
    carryForwardMaxDays: days().notNull().default(0),
    /** A certificate is needed when the request is longer than this. Null means never. */
    certificateAfterDays: days(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("leave_types_values", sql`${t.daysPerYear} >= 0 and ${t.noticeDays} >= 0 and ${t.carryForwardMaxDays} >= 0 and ${t.certificateAfterDays} >= 0`),
  ],
);

export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    leaveTypeId: uuid().notNull().references(() => leaveTypes.id),
    startDate: date().notNull(),
    endDate: date().notNull(),
    dayPart: dayPart().notNull().default("full"),
    reason: text().notNull(),
    certificateUrl: text(),
    status: leaveStatus().notNull().default("pending"),
    decidedBy: uuid().references(() => profiles.userId),
    decidedAt: timestamp({ withTimezone: true }),
    decisionNote: text(),
    isOverride: boolean().notNull().default(false),
    cancellationRequestedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  // The constraint that blocks overlapping requests is in a hand-written migration.
  (t) => [
    index().on(t.userId, t.startDate),
    index().on(t.status),
    check("leave_requests_dates", sql`${t.endDate} >= ${t.startDate}`),
    check("leave_requests_half_day", sql`${t.dayPart} = 'full' or ${t.startDate} = ${t.endDate}`),
    check("leave_requests_reason", sql`btrim(${t.reason}) <> ''`),
    check("leave_requests_certificate", driveUrl(t.certificateUrl)),
    check("leave_requests_not_own", sql`${t.decidedBy} <> ${t.userId}`),
    check("leave_requests_rejection_note", sql`${t.status} <> 'rejected' or btrim(coalesce(${t.decisionNote}, '')) <> ''`),
    check("leave_requests_override_note", sql`not ${t.isOverride} or btrim(coalesce(${t.decisionNote}, '')) <> ''`),
  ],
);

/** The exact working days charged for a request, excluding weekly offs and holidays. */
export const leaveRequestDays = pgTable(
  "leave_request_days",
  {
    id: uuid().primaryKey().defaultRandom(),
    leaveRequestId: uuid().notNull().references(() => leaveRequests.id),
    date: date().notNull(),
    amount: days().notNull(),
    /** Calendar year in which the leave year starts. */
    leaveYear: integer().notNull(),
  },
  (t) => [
    uniqueIndex("leave_request_days_once").on(t.leaveRequestId, t.date),
    index().on(t.date),
    check("leave_request_days_amount", sql`${t.amount} in (0.5, 1)`),
  ],
);

/** One row per person, type and year. Locked during approval so a balance is never overdrawn. */
export const leaveAccounts = pgTable(
  "leave_accounts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    leaveTypeId: uuid().notNull().references(() => leaveTypes.id),
    leaveYear: integer().notNull(),
  },
  (t) => [uniqueIndex("leave_accounts_once").on(t.userId, t.leaveTypeId, t.leaveYear)],
);

/** Append-only. The balance is the sum of the amounts. */
export const leaveLedger = pgTable(
  "leave_ledger",
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid().notNull().references(() => leaveAccounts.id),
    kind: ledgerKind().notNull(),
    amount: days().notNull(),
    leaveRequestId: uuid().references(() => leaveRequests.id),
    note: text(),
    createdBy: uuid().references(() => profiles.userId),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.accountId),
    index().on(t.leaveRequestId),
    uniqueIndex("leave_ledger_credit_once").on(t.accountId, t.kind).where(sql`${t.kind} in ('annual_credit', 'carry_forward')`),
  ],
);
