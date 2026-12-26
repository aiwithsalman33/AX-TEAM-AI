import { sql } from "drizzle-orm";
import { boolean, check, date, integer, pgTable, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";

/** Exactly one row, created by a migration. */
export const companySettings = pgTable(
  "company_settings",
  {
    id: integer().primaryKey().default(1),
    timezone: text().notNull().default("Asia/Kolkata"),
    openSessionLimitHours: integer().notNull().default(14),
    leaveYearStartMonth: smallint().notNull().default(1),
    prorateByJoiningDate: boolean().notNull().default(true),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("company_settings_single_row", sql`${t.id} = 1`),
    check("company_settings_limit", sql`${t.openSessionLimitHours} between 1 and 48`),
    check("company_settings_month", sql`${t.leaveYearStartMonth} between 1 and 12`),
  ],
);

/** The row with the latest effective_from on or before a date applies to that date. */
export const shiftSettings = pgTable(
  "shift_settings",
  {
    id: uuid().primaryKey().defaultRandom(),
    effectiveFrom: date().notNull().unique(),
    startTime: time().notNull(),
    endTime: time().notNull(),
    graceMinutes: integer().notNull().default(10),
    /** ISO weekdays: 1 = Monday, 7 = Sunday. */
    weeklyOffDays: smallint().array().notNull().default(sql`'{7}'::smallint[]`),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("shift_settings_times", sql`${t.startTime} <> ${t.endTime}`),
    check("shift_settings_grace", sql`${t.graceMinutes} between 0 and 240`),
    check("shift_settings_off_days", sql`${t.weeklyOffDays} <@ '{1,2,3,4,5,6,7}'::smallint[]`),
  ],
);

export const holidays = pgTable("holidays", {
  id: uuid().primaryKey().defaultRandom(),
  date: date().notNull().unique(),
  name: text().notNull(),
});
