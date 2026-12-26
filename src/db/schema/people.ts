import { sql } from "drizzle-orm";
import { boolean, check, date, index, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const userRole = pgEnum("user_role", ["admin", "manager", "employee"]);
export const authEventType = pgEnum("auth_event_type", ["login", "logout"]);

export const departments = pgTable(
  "departments",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("departments_active_name").on(sql`lower(${t.name})`).where(sql`${t.archivedAt} is null`),
    check("departments_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

export const teams = pgTable(
  "teams",
  {
    id: uuid().primaryKey().defaultRandom(),
    departmentId: uuid().notNull().references(() => departments.id),
    name: text().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("teams_active_name").on(t.departmentId, sql`lower(${t.name})`).where(sql`${t.archivedAt} is null`),
    check("teams_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

export const profiles = pgTable(
  "profiles",
  {
    // No cascade: a user with history can never be hard-deleted.
    userId: uuid().primaryKey().references(() => user.id),
    role: userRole().notNull(),
    teamId: uuid().references(() => teams.id),
    name: text().notNull(),
    email: text().notNull(),
    phone: text(),
    joiningDate: date().notNull(),
    mustChangePassword: boolean().notNull().default(true),
    /** When the user finished or skipped the tour of the app. */
    tourDoneAt: timestamp({ withTimezone: true }),
    deactivatedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.teamId),
    uniqueIndex("profiles_email").on(sql`lower(${t.email})`),
    check("profiles_team_matches_role", sql`(${t.role} = 'employee') = (${t.teamId} is not null)`),
    check("profiles_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

export const teamManagers = pgTable(
  "team_managers",
  {
    teamId: uuid().notNull().references(() => teams.id),
    managerId: uuid().notNull().references(() => profiles.userId),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.managerId] }), index().on(t.managerId)],
);

/** Login and logout history. Deliberately separate from attendance. */
export const authEvents = pgTable(
  "auth_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    type: authEventType().notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId, t.createdAt), index().on(t.createdAt)],
);
