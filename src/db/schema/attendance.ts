import { sql } from "drizzle-orm";
import { check, date, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { profiles } from "./people";

export const correctionStatus = pgEnum("correction_status", ["pending", "approved", "rejected", "cancelled"]);

export const workSessions = pgTable(
  "work_sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    /** The check-in date in the company timezone, also for sessions that cross midnight. */
    workDate: date().notNull(),
    checkInAt: timestamp({ withTimezone: true }).notNull(),
    checkOutAt: timestamp({ withTimezone: true }),
    /** Set when check-out was forgotten. The session then waits for a correction. */
    flaggedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("work_sessions_one_open")
      .on(t.userId)
      .where(sql`${t.checkOutAt} is null and ${t.flaggedAt} is null`),
    index().on(t.userId, t.workDate),
    index().on(t.workDate),
    check("work_sessions_order", sql`${t.checkOutAt} >= ${t.checkInAt}`),
  ],
);

export const breaks = pgTable(
  "breaks",
  {
    id: uuid().primaryKey().defaultRandom(),
    sessionId: uuid().notNull().references(() => workSessions.id),
    startAt: timestamp({ withTimezone: true }).notNull(),
    endAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex("breaks_one_open").on(t.sessionId).where(sql`${t.endAt} is null`),
    index().on(t.sessionId),
    check("breaks_order", sql`${t.endAt} >= ${t.startAt}`),
  ],
);

export const correctionRequests = pgTable(
  "correction_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    /** Null when the employee forgot to check in and no session exists. */
    sessionId: uuid().references(() => workSessions.id),
    workDate: date().notNull(),
    proposedCheckInAt: timestamp({ withTimezone: true }).notNull(),
    proposedCheckOutAt: timestamp({ withTimezone: true }).notNull(),
    /** The complete list of breaks after the correction. */
    proposedBreaks: jsonb().$type<{ startAt: string; endAt: string }[]>().default([]),
    reason: text().notNull(),
    status: correctionStatus().notNull().default("pending"),
    decidedBy: uuid().references(() => profiles.userId),
    decidedAt: timestamp({ withTimezone: true }),
    decisionNote: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.userId, t.workDate),
    uniqueIndex("correction_requests_one_pending").on(t.sessionId).where(sql`${t.status} = 'pending'`),
    check("correction_requests_order", sql`${t.proposedCheckOutAt} > ${t.proposedCheckInAt}`),
    check("correction_requests_reason", sql`btrim(${t.reason}) <> ''`),
    check("correction_requests_not_own", sql`${t.decidedBy} <> ${t.userId}`),
  ],
);

/** Append-only history of every correction. */
export const attendanceChanges = pgTable(
  "attendance_changes",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    sessionId: uuid().notNull().references(() => workSessions.id),
    correctionRequestId: uuid().references(() => correctionRequests.id),
    oldValue: jsonb(),
    newValue: jsonb().notNull(),
    reason: text().notNull(),
    changedBy: uuid().notNull().references(() => profiles.userId),
    changedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId), index().on(t.sessionId)],
);
