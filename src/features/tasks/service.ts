import { and, asc, desc, eq, gte, inArray, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { departments, profiles, projects, taskComments, taskLinks, tasks, taskStages, taskStatusHistory, taskTimeEntries, teams } from "@/db/schema";
import { UserError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/session";
import { formatDate } from "@/lib/time";
import { type Issue, movesFrom, type TaskPriority, taskKey, type TaskStatus, type TaskType } from "./workflow";

export type TaskInput = {
  teamId: string; projectId?: string; assigneeId?: string; title: string; description?: string;
  type: TaskType; priority: TaskPriority; dueDate?: string;
};

const values = (input: TaskInput) => ({
  ...input, projectId: input.projectId ?? null, assigneeId: input.assigneeId ?? null, description: input.description ?? null, dueDate: input.dueDate ?? null,
});

export async function createTask(tx: Tx, createdBy: string, { stages = [], status, ...input }: TaskInput & { stages?: string[]; status?: "backlog" | "todo" }) {
  const [row] = await tx.insert(tasks).values({ ...values(input), status, createdBy }).returning({ id: tasks.id });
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
/** The order of steps, who approves and the Drive link rule are enforced by the database. */
export const setTaskStatus = (tx: Tx, id: string, status: TaskStatus) => change(tx, id, { status });

/** Sends work back to its assignee with a comment that says what to change. */
export async function requestChanges(tx: Tx, id: string, authorId: string, note: string) {
  const sent = await tx.update(tasks).set({ status: "in_progress" }).where(and(eq(tasks.id, id), eq(tasks.status, "in_review"))).returning({ id: tasks.id });
  if (sent.length === 0) throw new UserError("This task is not in review any more.");
  await addComment(tx, id, authorId, `Changes requested: ${note}`);
}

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

export type TaskFilter = {
  teamId?: string; departmentId?: string; projectId?: string; assigneeId?: string | "none"; type?: TaskType; priority?: TaskPriority; statuses?: TaskStatus[];
  /** Part of the title, or a key such as AX-12. */
  search?: string; from?: string; to?: string; recent?: boolean; where?: SQL; sort?: TaskSort; descending?: boolean;
};

/** Leaves out tasks that were completed long ago. They stay in the reports. */
const isRecent = sql`(${tasks.status} <> 'completed' or ${tasks.updatedAt} > now() - interval '30 days')`;

/** A manager cannot read the profile of another manager, so that name comes from a function. */
const assigneeName = sql<string | null>`case when ${tasks.assigneeId} is not null then coalesce(${profiles.name}, app.task_assignee(${tasks.id})) end`;

const SORTS = { key: tasks.number, title: sql`lower(${tasks.title})`, status: tasks.status, assignee: assigneeName, priority: tasks.priority, due: tasks.dueDate };
export type TaskSort = keyof typeof SORTS;
export const isSort = (value: unknown): value is TaskSort => typeof value === "string" && Object.hasOwn(SORTS, value);

function matches(search: string) {
  const number = /^(?:ax-)?(\d{1,9})$/i.exec(search)?.[1];
  return or(sql`position(lower(${search}) in lower(${tasks.title})) > 0`, number ? eq(tasks.number, Number(number)) : undefined);
}

/** `from` and `to` filter by creation date in the company timezone. */
export async function listTasks(tx: Tx, filter: TaskFilter = {}, timezone = "UTC") {
  const created = sql`(${tasks.createdAt} at time zone ${timezone})::date`;
  const usual = [sql`${tasks.dueDate} asc nulls last`, desc(tasks.priority), asc(tasks.createdAt)];
  return tx
    .select({
      task: tasks, team: teams.name, department: departments.name, assignee: assigneeName,
      completedAt: sql<string | null>`(select max(h.changed_at)::text from ${taskStatusHistory} h
        where h.task_id = ${tasks.id} and h.to_status = 'completed' and ${tasks.status} = 'completed')`,
    })
    .from(tasks)
    // Left joins, because an employee who changed team keeps tasks of a team they no longer see.
    .leftJoin(teams, eq(teams.id, tasks.teamId))
    .leftJoin(departments, eq(departments.id, teams.departmentId))
    .leftJoin(profiles, eq(profiles.userId, tasks.assigneeId))
    .where(and(
      isNull(tasks.archivedAt),
      filter.teamId ? eq(tasks.teamId, filter.teamId) : undefined,
      filter.departmentId ? eq(teams.departmentId, filter.departmentId) : undefined,
      filter.projectId ? eq(tasks.projectId, filter.projectId) : undefined,
      filter.assigneeId === "none" ? isNull(tasks.assigneeId) : filter.assigneeId ? eq(tasks.assigneeId, filter.assigneeId) : undefined,
      filter.type ? eq(tasks.type, filter.type) : undefined,
      filter.priority ? eq(tasks.priority, filter.priority) : undefined,
      filter.statuses ? inArray(tasks.status, filter.statuses) : undefined,
      filter.search ? matches(filter.search) : undefined,
      filter.recent ? isRecent : undefined,
      filter.from ? gte(created, filter.from) : undefined,
      filter.to ? lte(created, filter.to) : undefined,
      filter.where,
    ))
    .orderBy(...(filter.sort ? [sql`${SORTS[filter.sort]} ${sql.raw(filter.descending ? "desc" : "asc")} nulls last`] : []), ...usual);
}
export type TaskRow = Awaited<ReturnType<typeof listTasks>>[number];

/** Work this person has to approve. An admin decides where no other manager can. */
const toReview = (user: Pick<CurrentUser, "id" | "role">) => and(
  isNull(tasks.archivedAt), eq(tasks.status, "in_review"),
  user.role === "admin" ? sql`not app.task_has_reviewer(${tasks.id})`
    : user.role === "manager" ? sql`${tasks.teamId} = any (app.managed_teams()) and ${tasks.assigneeId} is distinct from ${user.id}::uuid`
    : sql`false`,
)!;

export const tasksToReview = (tx: Tx, user: Pick<CurrentUser, "id" | "role">) => listTasks(tx, { where: toReview(user) });
export const countToReview = (tx: Tx, user: Pick<CurrentUser, "id" | "role">) => tx.$count(tasks, toReview(user));

/** The people who can be given a task, with their team. A manager appears once per team. */
export async function assignablePeople(tx: Tx) {
  const { rows } = await tx.execute<{ team_id: string; user_id: string; name: string }>(sql`select * from app.assignable_people() order by name`);
  return rows.map((r) => ({ id: r.user_id, name: r.name, teamId: r.team_id }));
}

/** The teams whose tasks a manager runs. An admin runs all of them. */
async function managedTeams(tx: Tx): Promise<Set<string>> {
  const { rows } = await tx.execute<{ id: string }>(sql`select unnest(app.managed_teams()) as id`);
  return new Set(rows.map((r) => r.id));
}

export async function viewerOf(tx: Tx, user: Pick<CurrentUser, "id" | "role">) {
  const admin = user.role === "admin";
  const managed = user.role === "manager" ? await managedTeams(tx) : new Set<string>();
  return (task: { teamId: string; assigneeId: string | null }) => ({ admin, manages: admin || managed.has(task.teamId), own: task.assigneeId === user.id });
}

/** Adds stages, time and the possible moves to a list of tasks. */
export async function toIssues(tx: Tx, user: Pick<CurrentUser, "id" | "role">, rows: Pick<TaskRow, "task" | "assignee" | "team">[], today: string): Promise<Issue[]> {
  const viewer = await viewerOf(tx, user);
  const extras = await taskExtras(tx, rows.map((r) => r.task.id));
  return rows.map(({ task, assignee, team }) => {
    const { stages, ms, running, project } = extras(task.id);
    const as = viewer(task);
    return {
      id: task.id, key: taskKey(task.number), title: task.title, type: task.type, priority: task.priority, status: task.status,
      due: task.dueDate && formatDate(task.dueDate), overdue: isOverdue(task, today), assignee, team, project,
      stagesDone: stages.filter((s) => s.doneAt).length, stages: stages.length, ms, running,
      moves: movesFrom(task.status, as), timer: canRecordTime(task, user),
    };
  });
}

export const canRecordTime = (task: { status: TaskStatus; assigneeId: string | null }, user: Pick<CurrentUser, "id" | "role">) =>
  user.role !== "admin" && task.assigneeId === user.id && (task.status === "todo" || task.status === "in_progress");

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
