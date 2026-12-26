import { FormDialog } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { SelectField } from "@/components/fields";
import { Empty, PageTitle, StatusTag, Tag, TextLink } from "@/components/page";
import { Button } from "@/components/ui/button";
import { withUser } from "@/db/client";
import { clock, staff } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import type { CurrentUser } from "@/lib/session";
import { formatDate } from "@/lib/time";
import { cn } from "cn";
import { isOverdue, listTasks, myTasks, type TaskStatus } from "./service";
import { StatusButtons } from "./status-buttons";
import { TaskForm } from "./task-form";

const COLUMNS: [TaskStatus, string][] = [["todo", "To do"], ["in_progress", "In progress"], ["completed", "Completed"]];

export async function TaskBoardPage({ user, teamId }: { user: CurrentUser; teamId?: string }) {
  const canManage = user.role !== "employee";
  const { items, teams, members, today } = await withUser(user.id, async (tx) => {
    const { today } = await clock(tx);
    if (!canManage) return { today, teams: [], members: [], items: (await myTasks(tx, user.id)).map((task) => ({ task, team: null as string | null, assignee: null as string | null })) };
    const teams = await listTeams(tx);
    const selected = teams.find((t) => t.id === teamId)?.id;
    return { today, teams, members: (await staff(tx)).filter((p) => p.role === "employee"), items: await listTasks(tx, { teamId: selected, recent: true }) };
  });
  return (
    <>
      <AutoRefresh />
      <PageTitle title={canManage ? "Tasks" : "My tasks"} description="Completed tasks stay here for 30 days. After that, find them in Reports.">
        {teams.length > 0 && (
          <FormDialog trigger="New task" title="New task" variant="default" size="default">
            <TaskForm teams={teams.map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }))} members={members} />
          </FormDialog>
        )}
      </PageTitle>
      {teams.length > 1 && (
        <form method="get" className="flex items-end gap-2">
          <SelectField label="Team" name="team" defaultValue={teamId ?? ""} placeholder="All teams" options={teams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }))} />
          <Button type="submit" variant="outline">Show</Button>
        </form>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {COLUMNS.map(([status, title]) => {
          const column = items.filter((i) => i.task.status === status);
          return (
            <section key={status} aria-label={title} className="grid content-start gap-3 rounded-2xl border bg-accent/60 p-3">
              <h2 className="font-medium">{title} <span className="text-muted-foreground">({column.length})</span></h2>
              {column.length === 0 && <Empty>Nothing here.</Empty>}
              {column.map(({ task, team, assignee }) => {
                const overdue = isOverdue(task, today);
                return (
                  <article key={task.id} className={cn("grid gap-2 rounded-xl border bg-card p-4 shadow-sm shadow-primary/5", overdue && "border-red-400 bg-red-50")}>
                    <TextLink href={`/${user.role}/tasks/${task.id}`}>{task.title}</TextLink>
                    <div className="flex flex-wrap gap-1.5">
                      <StatusTag value={task.priority} />{task.type === "video_edit" && <Tag tone="info">Video edit</Tag>}{overdue && <Tag tone="bad">Overdue</Tag>}
                    </div>
                    <p className="text-xs text-muted-foreground">{canManage && `${assignee ?? "Nobody assigned"} · ${team} · `}{task.dueDate ? `Due ${formatDate(task.dueDate)}` : "No due date"}</p>
                    <div className="flex flex-wrap gap-2"><StatusButtons id={task.id} status={task.status} canManage={canManage} /></div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </>
  );
}
