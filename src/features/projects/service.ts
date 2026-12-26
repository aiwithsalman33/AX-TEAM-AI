import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { departments, profiles, projects, tasks, teams } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { taskExtras } from "../tasks/service";

export type ProjectInput = { name: string; description?: string; startDate: string; dueDate: string };

export async function createProject(tx: Tx, createdBy: string, input: ProjectInput & { teamId: string }) {
  const [row] = await tx.insert(projects).values({ ...input, createdBy }).returning({ id: projects.id });
  return row!.id;
}

async function change(tx: Tx, id: string, set: Record<string, unknown>) {
  const updated = await tx.update(projects).set(set).where(eq(projects.id, id)).returning({ id: projects.id });
  if (updated.length === 0) throw new UserError("Project not found.");
}

export const updateProject = (tx: Tx, id: string, { description, ...input }: ProjectInput) => change(tx, id, { ...input, description: description ?? null });
export const setProjectArchived = (tx: Tx, id: string, archived: boolean) => change(tx, id, { archivedAt: archived ? sql`now()` : null });

type Progress = { total: number; completed: number; inProgress: number; ms: number };
const NOTHING: Progress = { total: 0, completed: 0, inProgress: 0, ms: 0 };

/** Counts whole projects, also for an employee who may only open their own modules. */
async function progress(tx: Tx): Promise<Map<string, Progress>> {
  const { rows } = await tx.execute<{ project_id: string; total: number; completed: number; in_progress: number; seconds: number }>(sql`select * from app.project_progress()`);
  return new Map(rows.map((r) => [r.project_id, { total: r.total, completed: r.completed, inProgress: r.in_progress, ms: r.seconds * 1000 }]));
}

const columns = { project: projects, team: teams.name, department: departments.name };

export async function listProjects(tx: Tx, archived = false) {
  const rows = await tx
    .select(columns).from(projects)
    .innerJoin(teams, eq(teams.id, projects.teamId)).innerJoin(departments, eq(departments.id, teams.departmentId))
    .where(archived ? sql`${projects.archivedAt} is not null` : isNull(projects.archivedAt))
    .orderBy(archived ? desc(projects.archivedAt) : asc(projects.dueDate), asc(projects.name)).limit(200);
  const all = await progress(tx);
  return rows.map((r) => ({ ...r, progress: all.get(r.project.id) ?? NOTHING }));
}
export type ProjectRow = Awaited<ReturnType<typeof listProjects>>[number];

/** For the task form. */
export const projectOptions = (tx: Tx) =>
  tx.select({ id: projects.id, name: projects.name, teamId: projects.teamId }).from(projects).where(isNull(projects.archivedAt)).orderBy(asc(projects.name));

/** A project with the modules that the current user may see. */
export async function projectDetail(tx: Tx, id: string) {
  const [row] = await tx
    .select(columns).from(projects)
    .innerJoin(teams, eq(teams.id, projects.teamId)).innerJoin(departments, eq(departments.id, teams.departmentId))
    .where(eq(projects.id, id));
  if (!row) return null;
  const modules = await tx
    .select({ task: tasks, assignee: profiles.name })
    .from(tasks).leftJoin(profiles, eq(profiles.userId, tasks.assigneeId))
    .where(and(eq(tasks.projectId, id), isNull(tasks.archivedAt))).orderBy(asc(tasks.createdAt));
  const extras = await taskExtras(tx, modules.map((m) => m.task.id));
  return { ...row, progress: (await progress(tx)).get(id) ?? NOTHING, modules: modules.map((m) => ({ ...m, extras: extras(m.task.id) })) };
}
