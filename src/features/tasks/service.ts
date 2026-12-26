import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { departments, profiles, projects, taskComments, taskLinks, tasks, taskStages, taskStatusHistory, taskTimeEntries, teams } from "@/db/schema";
import { UserError } from "@/lib/errors";

export type TaskStatus = typeof tasks.$inferSelect.status;
export type TaskInput = {
  teamId: string; projectId?: string; assigneeId?: string; title: string; description?: string;
  type: "general" | "video_edit"; priority: "low" | "medium" | "high" | "urgent"; dueDate?: string;
};

const values = (input: TaskInput) => ({
  ...input, projectId: input.projectId ?? null, assigneeId: input.assigneeId ?? null, description: input.description ?? null, dueDate: input.dueDate ?? null,
});

export async function createTask(tx: Tx, createdBy: string, { stages = [], ...input }: TaskInput & { stages?: string[] }) {
  const [row] = await tx.insert(tasks).values({ ...values(input), createdBy }).returning({ id: tasks.id });
  await insertStages(tx, row!.id, createdBy, stages, 0);
  return row!.id;
}

async function insertStages(tx: Tx, taskId: string, createdBy: string, titles: string[], from: number) {
  if (titles.length > 0) await tx.insert(taskStages).values(titles.map((title, i) => ({ taskId, title, createdBy, position: from + i })));
}

export async function addStages(tx: Tx, taskId: string, createdBy: string, titles: string[]) {
  const [last] = await tx.select({ n: sql<number>`coalesce(max(${taskStages.position}) + 1, 0)::int` }).from(taskStages).where(eq(taskStages.taskId, taskId));
  await insertStages(tx, taskId, createdBy, titles, last!.n);
}

/** The database records who finished the stage and when. */
export async function setStageDone(tx: Tx, id: string, done: boolean) {
  const updated = await tx.update(taskStages).set({ doneAt: done ? sql`now()` : null }).where(eq(taskStages.id, id)).returning({ id: taskStages.id });
  if (updated.length === 0) throw new UserError("Stage not found.");
}

export async function removeStage(tx: Tx, id: string) {
  const removed = await tx.delete(taskStages).where(eq(taskStages.id, id)).returning({ id: taskStages.id });
  if (removed.length === 0) throw new UserError("You cannot remove this stage.");
}

/** Starts or continues the timer of a task. Another running task is paused. */
export const startTask = (tx: Tx, id: string) => tx.execute(sql`select app.start_task(${id}::uuid)`);
export const pauseTask = (tx: Tx) => tx.execute(sql`select app.pause_task()`);

/** Time up to now for an entry that is still running. */
const entryMs = sql<number>`coalesce(sum(extract(epoch from coalesce(${taskTimeEntries.endedAt}, now()) - ${taskTimeEntries.startedAt})) * 1000, 0)::float`;
const isRunning = sql<boolean>`bool_or(${taskTimeEntries.endedAt} is null)`;

export type TaskExtras = { stages: (typeof taskStages.$inferSelect)[]; ms: number; running: boolean; project: string | null };

/** Stages, time and project name for many tasks at once. */
export async function taskExtras(tx: Tx, ids: string[]): Promise<(id: string) => TaskExtras> {
  if (ids.length === 0) return () => ({ stages: [], ms: 0, running: false, project: null });
  const stages = Map.groupBy(await tx.select().from(taskStages).where(inArray(taskStages.taskId, ids)).orderBy(asc(taskStages.position), asc(taskStages.createdAt)), (s) => s.taskId);
  const time = new Map((await tx.select({ id: taskTimeEntries.taskId, ms: entryMs, running: isRunning }).from(taskTimeEntries).where(inArray(taskTimeEntries.taskId, ids)).groupBy(taskTimeEntries.taskId)).map((t) => [t.id, t]));
  const names = new Map((await tx.select({ id: tasks.id, name: projects.name }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).where(inArray(tasks.id, ids))).map((p) => [p.id, p.name]));
  return (id) => ({ stages: stages.get(id) ?? [], ms: time.get(id)?.ms ?? 0, running: time.get(id)?.running ?? false, project: names.get(id) ?? null });
}

/** Time per person and task since a moment. */
export const timeSince = (tx: Tx, since: Date, userIds: string[]) =>
  tx.select({ userId: taskTimeEntries.userId, taskId: taskTimeEntries.taskId, ms: entryMs, running: isRunning })
    .from(taskTimeEntries).where(and(gte(taskTimeEntries.startedAt, since), inArray(taskTimeEntries.userId, userIds)))
    .groupBy(taskTimeEntries.userId, taskTimeEntries.taskId);

/** Time per day, person and task, for the report. An entry belongs to the day on which it started. */
export async function timeByDay(tx: Tx, filter: { from: string; to: string; teamId?: string; departmentId?: string; userId?: string }, timezone: string) {
  const day = sql<string>`((${taskTimeEntries.startedAt} at time zone ${timezone})::date)::text`;
  return tx
    .select({ date: day, userId: profiles.userId, name: profiles.name, team: teams.name, department: departments.name, taskId: tasks.id, task: tasks.title, project: projects.name, ms: entryMs })
    .from(taskTimeEntries)
    .innerJoin(profiles, eq(profiles.userId, taskTimeEntries.userId))
    .innerJoin(tasks, eq(tasks.id, taskTimeEntries.taskId))
    .leftJoin(teams, eq(teams.id, tasks.teamId)).leftJoin(departments, eq(departments.id, teams.departmentId))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(
      gte(day, filter.from), lte(day, filter.to),
      filter.teamId ? eq(tasks.teamId, filter.teamId) : undefined, filter.departmentId ? eq(teams.departmentId, filter.departmentId) : undefined,
      filter.userId ? eq(taskTimeEntries.userId, filter.userId) : undefined,
    ))
    .groupBy(sql`1`, profiles.userId, profiles.name, teams.name, departments.name, tasks.id, tasks.title, projects.name)
    .orderBy(sql`1`, asc(profiles.name), asc(tasks.title));
}

async function change(tx: Tx, id: string, set: Partial<typeof tasks.$inferInsert> | { archivedAt: ReturnType<typeof sql> }) {
  const updated = await tx.update(tasks).set(set).where(eq(tasks.id, id)).returning({ id: tasks.id });
  if (updated.length === 0) throw new UserError("Task not found.");
}

export const updateTask = (tx: Tx, id: string, input: TaskInput) => change(tx, id, values(input));
/** The order of statuses, who may reopen and the Drive link rule are enforced by the database. */
export const setTaskStatus = (tx: Tx, id: string, status: TaskStatus) => change(tx, id, { status });
export const archiveTask = (tx: Tx, id: string) => change(tx, id, { archivedAt: sql`now()` });

export async function addComment(tx: Tx, taskId: string, authorId: string, body: string) {
  await tx.insert(taskComments).values({ taskId, authorId, body });
}

export async function addLink(tx: Tx, taskId: string, addedBy: string, url: string, label?: string) {
  await tx.insert(taskLinks).values({ taskId, addedBy, url, label });
}

export async function removeLink(tx: Tx, id: string) {
  const removed = await tx.delete(taskLinks).where(eq(taskLinks.id, id)).returning({ id: taskLinks.id });
  if (removed.length === 0) throw new UserError("You cannot remove this link.");
}

export type TaskFilter = { teamId?: string; departmentId?: string; assigneeId?: string; from?: string; to?: string; recent?: boolean };

/** Leaves out tasks that were completed long ago. They stay in the reports. */
const isRecent = sql`(${tasks.status} <> 'completed' or ${tasks.updatedAt} > now() - interval '30 days')`;

/** `from` and `to` filter by creation date in the company timezone. */
export async function listTasks(tx: Tx, filter: TaskFilter = {}, timezone = "UTC") {
  const created = sql`(${tasks.createdAt} at time zone ${timezone})::date`;
  return tx
    .select({
      task: tasks, team: teams.name, department: departments.name, assignee: profiles.name,
      completedAt: sql<string | null>`(select max(h.changed_at)::text from ${taskStatusHistory} h
        where h.task_id = ${tasks.id} and h.to_status = 'completed' and ${tasks.status} = 'completed')`,
    })
    .from(tasks)
    .innerJoin(teams, eq(teams.id, tasks.teamId))
    .innerJoin(departments, eq(departments.id, teams.departmentId))
    .leftJoin(profiles, eq(profiles.userId, tasks.assigneeId))
    .where(and(
      isNull(tasks.archivedAt),
      filter.teamId ? eq(tasks.teamId, filter.teamId) : undefined,
      filter.departmentId ? eq(teams.departmentId, filter.departmentId) : undefined,
      filter.assigneeId ? eq(tasks.assigneeId, filter.assigneeId) : undefined,
      filter.recent ? isRecent : undefined,
      filter.from ? gte(created, filter.from) : undefined,
      filter.to ? lte(created, filter.to) : undefined,
    ))
    .orderBy(sql`${tasks.dueDate} asc nulls last`, desc(tasks.priority), asc(tasks.createdAt));
}

/** For an employee's own list, including tasks that stayed with an earlier team. */
export async function myTasks(tx: Tx, userId: string) {
  return tx.select().from(tasks).where(and(eq(tasks.assigneeId, userId), isNull(tasks.archivedAt), isRecent))
    .orderBy(sql`${tasks.dueDate} asc nulls last`, desc(tasks.priority));
}

export async function taskDetail(tx: Tx, id: string) {
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, id));
  if (!task) return null;
  const { rows } = await tx.execute<{ user_id: string; name: string }>(sql`select * from app.task_people(${id}::uuid)`);
  const names = new Map(rows.map((r) => [r.user_id, r.name]));
  return {
    task,
    nameOf: (userId: string | null) => (userId ? (names.get(userId) ?? "Former user") : "System"),
    comments: await tx.select().from(taskComments).where(eq(taskComments.taskId, id)).orderBy(asc(taskComments.createdAt)),
    links: await tx.select().from(taskLinks).where(eq(taskLinks.taskId, id)).orderBy(asc(taskLinks.createdAt)),
    extras: (await taskExtras(tx, [id]))(id),
    time: await tx.select({ userId: taskTimeEntries.userId, ms: entryMs, running: isRunning, last: sql<string>`max(${taskTimeEntries.startedAt})::text` })
      .from(taskTimeEntries).where(eq(taskTimeEntries.taskId, id)).groupBy(taskTimeEntries.userId),
    history: await tx.select().from(taskStatusHistory).where(eq(taskStatusHistory.taskId, id)).orderBy(asc(taskStatusHistory.changedAt)),
  };
}

export const isOverdue = (task: { dueDate: string | null; status: TaskStatus }, today: string) =>
  task.status !== "completed" && task.dueDate !== null && task.dueDate < today;
