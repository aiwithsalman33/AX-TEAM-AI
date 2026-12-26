import { CalendarDays, Clock, Layers, ListChecks } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionButton, FormDialog } from "@/components/action-form";
import { Empty, PageTitle, Progress, Section, Stat, StatGrid, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { clock, staff } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import { isOverdue } from "@/features/tasks/service";
import { StatusButtons } from "@/features/tasks/status-buttons";
import { TaskForm } from "@/features/tasks/task-form";
import { doneStages, TimeSpent } from "@/features/tasks/views";
import type { CurrentUser } from "@/lib/session";
import { formatDate, formatDuration } from "@/lib/time";
import { archiveProjectAction } from "./actions";
import { ProjectForm } from "./project-form";
import { Timing } from "./projects-page";
import { projectDetail, projectOptions } from "./service";

export async function ProjectPage({ user, id }: { user: CurrentUser; id: string }) {
  if (!z.uuid().safeParse(id).success) notFound();
  const canManage = user.role !== "employee";
  const data = await withUser(user.id, async (tx) => ({
    detail: await projectDetail(tx, id), ...(await clock(tx)), projects: canManage ? await projectOptions(tx) : [],
    teams: canManage ? await listTeams(tx) : [], members: canManage ? (await staff(tx)).filter((p) => p.role === "employee") : [],
  }));
  if (!data.detail) notFound();
  const { project, team, department, progress, modules } = data.detail;
  const { today } = data;
  const stages = modules.flatMap((m) => m.extras.stages);
  const archived = project.archivedAt !== null;
  return (
    <>
      <PageTitle back={{ href: `/${user.role}/projects`, label: "All projects" }} title={project.name} description={<span className="flex flex-wrap items-center gap-2">{department}, {team} {archived ? <Tag>Archived</Tag> : <Timing project={project} progress={progress} today={today} />}</span>}>
        {canManage && (
          <>
            {!archived && (
              <FormDialog trigger="Add module" title={`Add a module to ${project.name}`} description="A module is a task of this project. Split it into stages to follow its progress." variant="default">
                <TaskForm projectId={id} projects={data.projects} teams={data.teams.filter((t) => t.id === project.teamId).map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }))} members={data.members} />
              </FormDialog>
            )}
            <FormDialog trigger="Edit" title="Edit project"><ProjectForm project={project} startDate={project.startDate} dueDate={project.dueDate} /></FormDialog>
            {archived
              ? <ActionButton action={archiveProjectAction} values={{ id }} variant="outline" size="sm">Restore</ActionButton>
              : <ActionButton action={archiveProjectAction} values={{ id, archived: "on" }} variant="outline" size="sm" confirm="Archive this project? Its modules stay on the task board.">Archive</ActionButton>}
          </>
        )}
      </PageTitle>
      {project.description && <p className="max-w-3xl break-words whitespace-pre-wrap">{project.description}</p>}
      <StatGrid>
        <Stat icon={Layers} label="Modules done" value={`${progress.completed} of ${progress.total}`} hint={`${progress.inProgress} in progress`} />
        <Stat icon={ListChecks} label={canManage ? "Stages done" : "My stages done"} value={`${stages.filter((s) => s.doneAt).length} of ${stages.length}`} tone="green" />
        <Stat icon={Clock} label="Time spent" value={formatDuration(progress.ms)} tone="blue" />
        <Stat icon={CalendarDays} label="Due" value={formatDate(project.dueDate).replace(/,? \d{4}$/, "")} hint={`Started ${formatDate(project.startDate)}`} tone="amber" />
      </StatGrid>
      <Progress done={progress.completed} total={progress.total} label="Modules done" />
      <Section title={canManage ? "Modules" : "My modules"} description={canManage ? undefined : "You see the modules that are assigned to you."}>
        {modules.length === 0 && <Empty>{canManage ? "There are no modules yet. Add the first one." : "No module of this project is assigned to you."}</Empty>}
        <ol className="divide-y">
          {modules.map(({ task, assignee, extras }) => (
            <li key={task.id} className="grid gap-4 py-5 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-8">
              <div className="grid content-start gap-3">
                <div className="flex flex-wrap items-center gap-2"><h3><TextLink href={`/${user.role}/tasks/${task.id}`}>{task.title}</TextLink></h3><StatusTag value={task.status} />{isOverdue(task, today) && <Tag tone="bad">Overdue</Tag>}</div>
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>{assignee ?? "Nobody assigned"}</span><span>{task.dueDate ? `Due ${formatDate(task.dueDate)}` : "No due date"}</span><TimeSpent extras={extras} /></p>
                <div className="flex flex-wrap gap-2"><StatusButtons id={task.id} status={task.status} canManage={canManage} running={extras.running} /></div>
              </div>
              <div className="grid content-start gap-2 text-sm">
                {extras.stages.length === 0 ? <p className="text-muted-foreground">No stages</p> : <Progress done={doneStages(extras)} total={extras.stages.length} label={`Stages of ${task.title} done`} />}
                <ol className="grid gap-1.5">
                  {extras.stages.map((s) => <li key={s.id} className="flex items-start gap-2.5"><span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${s.doneAt ? "bg-emerald-500" : "bg-border"}`} /><span className={`min-w-0 break-words ${s.doneAt ? "text-muted-foreground" : ""}`}>{s.title}<span className="sr-only">: {s.doneAt ? "done" : "open"}</span></span></li>)}
                </ol>
              </div>
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
