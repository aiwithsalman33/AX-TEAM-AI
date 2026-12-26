import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { departments, profiles, taskComments, taskLinks, tasks, taskStatusHistory, teams } from "@/db/schema";
import { UserError } from "@/lib/errors";

export type TaskStatus = typeof tasks.$inferSelect.status;
export type TaskInput = {
  teamId: string; assigneeId?: string; title: string; description?: string;
  type: "general" | "video_edit"; priority: "low" | "medium" | "high" | "urgent"; dueDate?: string;
};

const values = (input: TaskInput) => ({
  ...input, assigneeId: input.assigneeId ?? null, description: input.description ?? null, dueDate: input.dueDate ?? null,
});

export async function createTask(tx: Tx, createdBy: string, input: TaskInput) {
  const [row] = await tx.insert(tasks).values({ ...values(input), createdBy }).returning({ id: tasks.id });
  return row!.id;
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
    history: await tx.select().from(taskStatusHistory).where(eq(taskStatusHistory.taskId, id)).orderBy(asc(taskStatusHistory.changedAt)),
  };
}

export const isOverdue = (task: { dueDate: string | null; status: TaskStatus }, today: string) =>
  task.status !== "completed" && task.dueDate !== null && task.dueDate < today;
