import Link from "next/link";
import { FormDialog } from "@/components/action-form";
import { Empty, PageTitle, Progress, Tabs, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import type { CurrentUser } from "@/lib/session";
import { addDays, datesBetween, formatDate, formatDuration } from "@/lib/time";
import { ProjectForm } from "./project-form";
import { listProjects, type ProjectRow } from "./service";

/** Where a project stands in its time, for example "Day 3 of 7". */
export function Timing({ project, progress, today }: Pick<ProjectRow, "project" | "progress"> & { today: string }) {
  if (progress.total > 0 && progress.completed === progress.total) return <Tag tone="good">Completed</Tag>;
  if (today > project.dueDate) return <Tag tone="bad">Overdue</Tag>;
  if (today < project.startDate) return <Tag>Starts {formatDate(project.startDate)}</Tag>;
  return <Tag tone="info">Day {datesBetween(project.startDate, today).length} of {datesBetween(project.startDate, project.dueDate).length}</Tag>;
}

export async function ProjectsPage({ user, archived }: { user: CurrentUser; archived: boolean }) {
  const canManage = user.role !== "employee";
  const { projects, teams, today } = await withUser(user.id, async (tx) => ({
    ...(await clock(tx)), projects: await listProjects(tx, archived), teams: canManage ? await listTeams(tx) : [],
  }));
  return (
    <>
      <PageTitle title="Projects" description={canManage ? "Plan a project, split it into modules and follow each stage." : "The projects of your team, and how far each one is."}>
        {teams.length > 0 && (
          <FormDialog trigger="New project" title="New project" description="Add its modules after you create it." variant="default" size="default">
            <ProjectForm teams={teams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }))} startDate={today} dueDate={addDays(today, 6)} />
          </FormDialog>
        )}
      </PageTitle>
      <Tabs label="Projects" items={[{ href: "?", label: "Active", active: !archived }, { href: "?show=archived", label: "Archived", active: archived }]} />
      {projects.length === 0 && <Empty>{archived ? "There are no archived projects." : canManage ? "There are no projects yet. Create the first one." : "Your team has no projects yet."}</Empty>}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {projects.map(({ project, team, department, progress }) => (
          <li key={project.id}>
            <Link href={`/${user.role}/projects/${project.id}`} prefetch={false} className="grid h-full content-between gap-5 rounded-xl border bg-card p-5 transition-colors hover:border-primary/50">
              <span className="grid gap-2">
                <span className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0 text-base font-semibold break-words">{project.name}</span><Timing project={project} progress={progress} today={today} /></span>
                <span className="text-sm text-muted-foreground">{department}, {team}</span>
                {project.description && <span className="line-clamp-2 text-sm">{project.description}</span>}
              </span>
              <span className="grid gap-2 text-sm">
                <span className="flex justify-between gap-3 text-muted-foreground"><span>{progress.completed} of {progress.total} modules done</span><span className="tabular-nums">{formatDuration(progress.ms)}</span></span>
                <Progress done={progress.completed} total={progress.total} label="Modules done" />
                <span className="text-xs text-muted-foreground">Due {formatDate(project.dueDate)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
