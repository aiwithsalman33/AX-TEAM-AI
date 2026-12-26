import { FormDialog } from "@/components/action-form";
import { SelectField } from "@/components/fields";
import { Empty, PageTitle, TextLink } from "@/components/page";
import { Button } from "@/components/ui/button";
import { withUser } from "@/db/client";
import { clock, staff } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import { projectOptions } from "@/features/projects/service";
import type { CurrentUser } from "@/lib/session";
import { listTasks, myTasks, taskExtras, type TaskStatus } from "./service";
import { TaskForm } from "./task-form";
import { TaskCard } from "./views";

const COLUMNS: [TaskStatus, string, string][] = [["todo", "To do", "bg-muted-foreground/50"], ["in_progress", "In progress", "bg-primary"], ["completed", "Completed", "bg-emerald-500"]];

/** A card costs far more to draw than a table row, so a column starts with the most urgent or newest ones. */
const SHOWN = 30;

export async function TaskBoardPage({ user, params }: { user: CurrentUser; params: Record<string, string> }) {
  const teamId = params.team;
  const limit = params.all === "1" ? Infinity : SHOWN;
  const canManage = user.role !== "employee";
  const { columns, teams, members, projects, today, extras } = await withUser(user.id, async (tx) => {
    const { today } = await clock(tx);
    const teams = canManage ? await listTeams(tx) : [];
    const items = canManage
      ? await listTasks(tx, { teamId: teams.find((t) => t.id === teamId)?.id, recent: true })
      : (await myTasks(tx, user.id)).map((task) => ({ task, team: null, assignee: null }));
    const columns = COLUMNS.map(([status, title, dot]) => {
      const all = items.filter((i) => i.task.status === status);
      if (status === "completed") all.sort((a, b) => b.task.updatedAt.getTime() - a.task.updatedAt.getTime());
      return { status, title, dot, total: all.length, shown: all.slice(0, limit) };
    });
    return {
      today, teams, columns, extras: await taskExtras(tx, columns.flatMap((c) => c.shown.map((i) => i.task.id))),
      members: canManage ? (await staff(tx)).filter((p) => p.role === "employee") : [], projects: canManage ? await projectOptions(tx) : [],
    };
  });
  const options = teams.map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }));
  return (
    <>
      <PageTitle title={canManage ? "Tasks" : "My tasks"} description={canManage ? "Completed tasks stay here for 30 days. After that, find them in Reports." : "Press Start when you begin. The time stops when you pause, take a break or check out."}>
        {teams.length > 0 && (
          <FormDialog trigger="New task" title="New task" variant="default" size="default"><TaskForm teams={options} members={members} projects={projects} /></FormDialog>
        )}
      </PageTitle>
      {teams.length > 1 && (
        <form method="get" className="flex items-end gap-2">
          <SelectField label="Team" name="team" defaultValue={teamId ?? ""} placeholder="All teams" options={options.map((t) => ({ value: t.id, label: t.label }))} />
          <Button type="submit" variant="outline">Show</Button>
        </form>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {columns.map(({ status, title, dot, total, shown }) => (
          <section key={status} aria-label={title} className="grid content-start gap-3 rounded-xl bg-muted p-3">
            <h2 className="flex items-center gap-2 px-1 text-sm font-medium"><span aria-hidden className={`size-2 rounded-full ${dot}`} />{title}<span className="text-muted-foreground tabular-nums">{total}</span></h2>
            {total === 0 && <Empty>No tasks here.</Empty>}
            {shown.map(({ task, team, assignee }) => <TaskCard key={task.id} task={task} extras={extras(task.id)} today={today} base={`/${user.role}`} canManage={canManage} assignee={assignee} team={team} />)}
            {total > shown.length && <p className="px-1 py-2 text-sm"><TextLink href={`?${new URLSearchParams({ ...(teamId ? { team: teamId } : {}), all: "1" })}`}>Show all {total}</TextLink></p>}
          </section>
        ))}
      </div>
    </>
  );
}
