import { sql } from "drizzle-orm";
import { check, date, index, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { profiles, teams } from "./people";
import { driveUrl } from "./shared";

export const taskType = pgEnum("task_type", ["general", "video_edit"]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high", "urgent"]);
export const taskStatus = pgEnum("task_status", ["todo", "in_progress", "completed"]);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().primaryKey().defaultRandom(),
    teamId: uuid().notNull().references(() => teams.id),
    assigneeId: uuid().references(() => profiles.userId),
    title: text().notNull(),
    description: text(),
    type: taskType().notNull().default("general"),
    priority: taskPriority().notNull().default("medium"),
    dueDate: date(),
    status: taskStatus().notNull().default("todo"),
    createdBy: uuid().notNull().references(() => profiles.userId),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.teamId, t.status),
    index().on(t.assigneeId, t.status),
    check("tasks_title_not_blank", sql`btrim(${t.title}) <> ''`),
  ],
);

/** Append-only, written by a trigger. */
export const taskStatusHistory = pgTable(
  "task_status_history",
  {
    id: uuid().primaryKey().defaultRandom(),
    taskId: uuid().notNull().references(() => tasks.id),
    fromStatus: taskStatus(),
    toStatus: taskStatus().notNull(),
    changedBy: uuid().references(() => profiles.userId),
    changedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.taskId, t.changedAt)],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: uuid().primaryKey().defaultRandom(),
    taskId: uuid().notNull().references(() => tasks.id),
    authorId: uuid().notNull().references(() => profiles.userId),
    body: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.taskId, t.createdAt),
    check("task_comments_body_not_blank", sql`btrim(${t.body}) <> ''`),
  ],
);

export const taskLinks = pgTable(
  "task_links",
  {
    id: uuid().primaryKey().defaultRandom(),
    taskId: uuid().notNull().references(() => tasks.id),
    url: text().notNull(),
    label: text(),
    addedBy: uuid().notNull().references(() => profiles.userId),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.taskId), check("task_links_drive_only", driveUrl(t.url))],
);
