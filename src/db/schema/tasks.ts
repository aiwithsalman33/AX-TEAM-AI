import { sql } from "drizzle-orm";
import { check, date, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { profiles, teams } from "./people";
import { driveUrl } from "./shared";

export const taskType = pgEnum("task_type", ["general", "video_edit", "story", "bug"]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high", "urgent"]);
/** In the order of the workflow. The database lets a task move forward one step at a time. */
export const taskStatus = pgEnum("task_status", ["backlog", "todo", "in_progress", "in_review", "completed"]);

/** A larger piece of work of one team. Its modules are tasks. */
export const projects = pgTable(
  "projects",
  {
    id: uuid().primaryKey().defaultRandom(),
    teamId: uuid().notNull().references(() => teams.id),
    name: text().notNull(),
    description: text(),
    startDate: date().notNull(),
    dueDate: date().notNull(),
    createdBy: uuid().notNull().references(() => profiles.userId),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.teamId),
    check("projects_name_not_blank", sql`btrim(${t.name}) <> ''`),
    check("projects_dates", sql`${t.dueDate} >= ${t.startDate}`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Shown as AX-12. Never changes and is never used again. */
    number: integer().notNull().generatedAlwaysAsIdentity(),
    teamId: uuid().notNull().references(() => teams.id),
    /** Set when the task is a module of a project. */
    projectId: uuid().references(() => projects.id),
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
    uniqueIndex("tasks_number").on(t.number),
    index().on(t.teamId, t.status),
    index().on(t.assigneeId, t.status),
    index().on(t.projectId),
    check("tasks_title_not_blank", sql`btrim(${t.title}) <> ''`),
  ],
);

/** The stages of a task, done one after another or in any order. */
export const taskStages = pgTable(
  "task_stages",
  {
    id: uuid().primaryKey().defaultRandom(),
    taskId: uuid().notNull().references(() => tasks.id),
    title: text().notNull(),
    position: integer().notNull().default(0),
    doneAt: timestamp({ withTimezone: true }),
    doneBy: uuid().references(() => profiles.userId),
    createdBy: uuid().notNull().references(() => profiles.userId),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.taskId, t.position), check("task_stages_title_not_blank", sql`btrim(${t.title}) <> ''`)],
);

/** Time worked on a task. Only database functions write here. */
export const taskTimeEntries = pgTable(
  "task_time_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().notNull().references(() => profiles.userId),
    taskId: uuid().notNull().references(() => tasks.id),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex("task_time_entries_one_running").on(t.userId).where(sql`${t.endedAt} is null`),
    index().on(t.userId, t.startedAt),
    index().on(t.taskId),
    check("task_time_entries_order", sql`${t.endedAt} >= ${t.startedAt}`),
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
