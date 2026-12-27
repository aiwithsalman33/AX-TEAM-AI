import { z } from "zod";
import { FormDialog } from "@/components/action-form";
import { PageTitle, Tabs, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import { projectOptions } from "@/features/projects/service";
import type { CurrentUser } from "@/lib/session";
import { Board } from "./board";
import { FilterBar } from "./filter-bar";
import { IssueTable } from "./issue-table";
import { assignablePeople, isSort, listTasks, type TaskSort, toIssues } from "./service";
import { TaskForm } from "./task-form";
import { BOARD, PRIORITY_LABEL, STATUS_LABEL, STATUSES, type TaskPriority, type TaskStatus, TYPE_LABEL, type TaskType } from "./workflow";

/** A card costs far more to draw than a table row, so a column starts with the most urgent or newest ones. */
const SHOWN = { board: 30, list: 100, backlog: 100 };
type View = keyof typeof SHOWN;

const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const keys = <T extends string>(labels: Record<T, string>) => Object.keys(labels) as [T, ...T[]];
/** A filter in the address that makes no sense is ignored. */
const filters = z.object({
  view: z.enum(["board", "list", "backlog"]).catch("board"),
  q: z.string().trim().max(100).optional().catch(undefined),
  team: z.uuid().optional().catch(undefined), project: z.uuid().optional().catch(undefined),
  assignee: z.union([z.uuid(), z.enum(["me", "none"])]).optional().catch(undefined),
  type: z.enum(keys<TaskType>(TYPE_LABEL)).optional().catch(undefined), priority: z.enum(keys<TaskPriority>(PRIORITY_LABEL)).optional().catch(undefined),
  status: z.enum(keys<TaskStatus>(STATUS_LABEL)).optional().catch(undefined),
  sort: z.custom<TaskSort>(isSort).optional().catch(undefined), dir: z.literal("desc").optional().catch(undefined), all: z.literal("1").optional().catch(undefined),
});

export async function TasksPage({ user, params }: { user: CurrentUser; params: Record<string, string> }) {
  const f = filters.parse(params);
  const canManage = user.role !== "employee";
  const view: View = f.view === "backlog" && !canManage ? "board" : f.view;
  const limit = f.all ? Infinity : SHOWN[view];
  const data = await withUser(user.id, async (tx) => {
    const { today } = await clock(tx);
    const rows = await listTasks(tx, {
      teamId: f.team, projectId: f.project, type: f.type, priority: f.priority, search: f.q, recent: true,
      assigneeId: canManage ? (f.assignee === "me" ? user.id : f.assignee) : user.id,
      statuses: view === "board" ? BOARD : view === "backlog" ? ["backlog"] : f.status && [f.status],
      sort: view === "board" ? undefined : f.sort, descending: f.dir === "desc",
    });
    const totals = Object.fromEntries(STATUSES.map((s) => [s, rows.filter((r) => r.task.status === s).length]));
    const shown = view !== "board" ? rows.slice(0, limit) : BOARD.flatMap((status) => {
      const column = rows.filter((r) => r.task.status === status);
      if (status === "completed") column.sort((a, b) => b.task.updatedAt.getTime() - a.task.updatedAt.getTime());
      return column.slice(0, limit);
    });
    return {
      totals, count: rows.length, issues: await toIssues(tx, user, shown, today),
      teams: canManage ? await listTeams(tx) : [], members: canManage ? await assignablePeople(tx) : [], projects: await projectOptions(tx),
    };
  });
  const teams = data.teams.map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }));
  const base = `/${user.role}`;
  /** The same page with some of its filters changed. */
  const href = (change: Record<string, string | undefined>) => {
    const next = Object.entries({ ...f, view, ...change }).filter((e): e is [string, string] => Boolean(e[1]));
    return `${base}/tasks?${new URLSearchParams(next)}`;
  };
  const people = [...new Map(data.members.filter((m) => !f.team || m.teamId === f.team).map((m) => [m.id, m])).values()];
  const wanted = f.assignee === "me" ? user.id : f.assignee;
  const filtered = [f.q, f.team, f.project, f.assignee, f.type, f.priority, f.status].some(Boolean);
  const tabs: [View, string][] = [["board", "Board"], ["list", "List"], ...(canManage ? [["backlog", "Backlog"] as [View, string]] : [])];
  return (
    <>
      <PageTitle title={canManage ? "Tasks" : "My tasks"} description={canManage ? "Done tasks stay here for 30 days. After that, find them in Reports." : "Press Start when you begin. When every stage is done, move the task to In review."}>
        {teams.length > 0 && (
          <FormDialog trigger="New task" title="New task" variant="default" size="default"><TaskForm teams={teams} members={data.members} projects={data.projects} /></FormDialog>
        )}
      </PageTitle>
      <Tabs label="View" items={tabs.map(([v, label]) => ({ href: href({ view: v, sort: undefined, dir: undefined, status: undefined, all: undefined }), label, active: v === view }))} />
      <FilterBar
        action={`${base}/tasks`} search={f.q} clearHref={filtered ? `${base}/tasks?view=${view}` : undefined}
        hidden={{ view, ...(f.sort && view !== "board" ? { sort: f.sort, ...(f.dir ? { dir: f.dir } : {}) } : {}) }}
        people={people.slice(0, 8).map((p) => ({ name: p.name, href: href({ assignee: wanted === p.id ? undefined : p.id, all: undefined }), active: wanted === p.id }))}
        choices={[
          ...(canManage ? [{ name: "assignee", label: "Assignee", value: wanted, options: [...(user.role === "manager" && !people.some((p) => p.id === user.id) ? [{ value: user.id, label: user.name }] : []), ...people.map((p) => ({ value: p.id, label: p.id === user.id ? `${p.name} (me)` : p.name })), { value: "none", label: "Unassigned" }] }] : []),
          ...(teams.length > 1 ? [{ name: "team", label: "Team", value: f.team, options: teams.map((t) => ({ value: t.id, label: t.label })) }] : []),
          ...(data.projects.length > 0 ? [{ name: "project", label: "Project", value: f.project, options: data.projects.map((p) => ({ value: p.id, label: p.name })) }] : []),
          { name: "type", label: "Type", value: f.type, options: options(TYPE_LABEL) }, { name: "priority", label: "Priority", value: f.priority, options: options(PRIORITY_LABEL) },
          ...(view === "list" ? [{ name: "status", label: "Status", value: f.status, options: options(STATUS_LABEL) }] : []),
        ]}
      />
      {view === "board" ? <Board issues={data.issues} totals={data.totals} base={base} allHref={href({ all: "1" })} /> : (
        <div className="grid gap-3">
          {view === "backlog" && <p className="text-sm text-muted-foreground">Ideas and work that is not planned yet. Move a task to To do when it is ready to start.</p>}
          <IssueTable
            issues={data.issues} base={base} empty={filtered ? "No task matches these filters." : view === "backlog" ? "The backlog is empty." : "There are no tasks yet."}
            sorting={{ by: f.sort, descending: f.dir === "desc", href: (by, descending) => href({ sort: by, dir: descending ? "desc" : undefined }) }}
          />
          {data.count > data.issues.length && <p className="text-sm"><TextLink href={href({ all: "1" })}>Show all {data.count}</TextLink></p>}
        </div>
      )}
    </>
  );
}
