import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { Field, TextField } from "@/components/fields";
import { Avatar, Empty, PageTitle, Section, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { clock, staff } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import { projectOptions } from "@/features/projects/service";
import type { CurrentUser } from "@/lib/session";
import { formatDate, formatDateTime, formatDuration } from "@/lib/time";
import { addCommentAction, addLinkAction, archiveTaskAction, removeLinkAction } from "./actions";
import { isOverdue, taskDetail } from "./service";
import { StatusButtons } from "./status-buttons";
import { TaskForm } from "./task-form";
import { StageList, TimeSpent } from "./views";

export async function TaskPage({ user, id }: { user: CurrentUser; id: string }) {
  if (!z.uuid().safeParse(id).success) notFound();
  const canManage = user.role !== "employee";
  const data = await withUser(user.id, async (tx) => ({
    detail: await taskDetail(tx, id), ...(await clock(tx)), projects: await projectOptions(tx),
    teams: canManage ? await listTeams(tx) : [], members: canManage ? (await staff(tx)).filter((p) => p.role === "employee") : [],
  }));
  if (!data.detail || data.detail.task.archivedAt) notFound();
  const { task, comments, links, history, nameOf, extras, time } = data.detail;
  const tz = data.timezone;
  const project = data.projects.find((p) => p.id === task.projectId);
  const facts: [string, React.ReactNode][] = [
    ["Assigned to", task.assigneeId ? nameOf(task.assigneeId) : "Nobody"], ["Created by", nameOf(task.createdBy)],
    ...(task.projectId ? [["Project", project ? <TextLink key="p" href={`/${user.role}/projects/${project.id}`}>{project.name}</TextLink> : extras.project ?? "Archived project"]] as [string, React.ReactNode][] : []),
    ["Due", <span key="d" className="flex flex-wrap gap-1.5">{formatDate(task.dueDate)}{isOverdue(task, data.today) && <Tag tone="bad">Overdue</Tag>}</span>],
    ["Priority", <StatusTag key="p" value={task.priority} />], ["Type", task.type === "video_edit" ? "Video edit" : "General"],
  ];
  return (
    <>
      <PageTitle back={{ href: `/${user.role}/tasks`, label: "Back to tasks" }} title={task.title} description={<StatusTag value={task.status} />}>
        <StatusButtons id={task.id} status={task.status} canManage={canManage} running={extras.running} />
        {canManage && (
          <>
            <FormDialog trigger="Edit" title="Edit task"><TaskForm task={task} teams={data.teams.map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }))} members={data.members} projects={data.projects} /></FormDialog>
            <ActionButton action={archiveTaskAction} values={{ id: task.id }} variant="outline" size="sm" confirm="Archive this task? It disappears from every list.">Archive</ActionButton>
          </>
        )}
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          {task.description && <Section title="Description"><p className="break-words whitespace-pre-wrap">{task.description}</p></Section>}
          <Section title="Stages">
            <StageList taskId={task.id} stages={extras.stages} locked={task.status === "completed"} mayRemove={(createdBy) => canManage || createdBy === user.id} nameOf={nameOf} timezone={tz} />
          </Section>
          <Section title="Google Drive links">
            <div className="grid gap-4">
              {links.length === 0 && <Empty>{task.type === "video_edit" ? "Add a Drive link before you complete this video edit." : "There are no links yet."}</Empty>}
              {links.length > 0 && (
                <ul className="grid gap-2">
                  {links.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all text-accent-foreground underline underline-offset-4">{l.label ?? l.url}</a>
                      {(canManage || l.addedBy === user.id) && <ActionButton action={removeLinkAction} values={{ id: l.id }} variant="ghost" size="sm" confirm="Remove this link?">Remove</ActionButton>}
                    </li>
                  ))}
                </ul>
              )}
              <ActionForm action={addLinkAction} submit="Add link" variant="outline" size="sm" className="grid justify-items-start gap-3 [&>div]:w-full">
                <input type="hidden" name="taskId" value={task.id} />
                <Field label="Drive link" name="url" type="url" placeholder="https://drive.google.com/…" required maxLength={2000} hint={canManage ? "Only links on drive.google.com" : "Share the file with your manager in Drive first, or they cannot open it."} />
                <Field label="Name (optional)" name="label" maxLength={100} />
              </ActionForm>
            </div>
          </Section>
          <Section title="Comments">
            <div className="grid gap-4">
              {comments.length === 0 && <Empty>There are no comments yet.</Empty>}
              {comments.length > 0 && (
                <ul className="grid gap-4">
                  {comments.map((c) => (
                    <li key={c.id} className="flex gap-3">
                      <Avatar name={nameOf(c.authorId)} className="size-8 text-xs" />
                      <div className="min-w-0"><p className="text-sm"><span className="font-medium">{nameOf(c.authorId)}</span> <span className="text-xs text-muted-foreground">{formatDateTime(c.createdAt, tz)}</span></p><p className="break-words whitespace-pre-wrap">{c.body}</p></div>
                    </li>
                  ))}
                </ul>
              )}
              <ActionForm action={addCommentAction} submit="Add comment" size="sm" className="grid justify-items-start gap-3 [&>div]:w-full">
                <input type="hidden" name="taskId" value={task.id} />
                <TextField label="Comment" name="body" required maxLength={5000} />
              </ActionForm>
            </div>
          </Section>
        </div>
        <div className="grid gap-6">
          <Section title="Details">
            <dl className="grid gap-3 text-sm">{facts.map(([label, value]) => <div key={label} className="flex items-start justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 text-right break-words">{value}</dd></div>)}</dl>
          </Section>
          <Section title="Time spent">
            <p className="text-2xl font-semibold tabular-nums">{formatDuration(extras.ms)}</p>
            {time.length === 0 && <p className="mt-1 text-sm text-muted-foreground">Nobody has worked on this yet.</p>}
            <ul className="mt-2 grid gap-2 text-sm">
              {time.map((t) => <li key={t.userId} className="flex justify-between gap-3"><span>{nameOf(t.userId)}</span><TimeSpent extras={t} /></li>)}
            </ul>
          </Section>
          <Section title="Status history">
            <ul className="grid gap-3 text-sm">
              {history.map((h) => <li key={h.id} className="grid justify-items-start gap-1"><StatusTag value={h.toStatus} /><span className="text-xs text-muted-foreground">{nameOf(h.changedBy)}, {formatDateTime(h.changedAt, tz)}</span></li>)}
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}
