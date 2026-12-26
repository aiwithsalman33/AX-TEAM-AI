import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { Field, TextField } from "@/components/fields";
import { Empty, PageTitle, Section, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { clock, staff } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import type { CurrentUser } from "@/lib/session";
import { formatDate, formatDateTime } from "@/lib/time";
import { addCommentAction, addLinkAction, archiveTaskAction, removeLinkAction } from "./actions";
import { isOverdue, taskDetail } from "./service";
import { StatusButtons } from "./status-buttons";
import { TaskForm } from "./task-form";

export async function TaskPage({ user, id }: { user: CurrentUser; id: string }) {
  if (!z.uuid().safeParse(id).success) notFound();
  const canManage = user.role !== "employee";
  const data = await withUser(user.id, async (tx) => ({
    detail: await taskDetail(tx, id), ...(await clock(tx)),
    teams: canManage ? await listTeams(tx) : [], members: canManage ? (await staff(tx)).filter((p) => p.role === "employee") : [],
  }));
  if (!data.detail || data.detail.task.archivedAt) notFound();
  const { task, comments, links, history, nameOf } = data.detail;
  const tz = data.timezone;
  return (
    <>
      <TextLink href={`/${user.role}/tasks`}>Back to tasks</TextLink>
      <PageTitle title={task.title} description={`${nameOf(task.assigneeId) === "System" ? "Nobody assigned" : `Assigned to ${nameOf(task.assigneeId)}`}. Created by ${nameOf(task.createdBy)}.`}>
        <StatusButtons id={task.id} status={task.status} canManage={canManage} />
        {canManage && (
          <>
            <FormDialog trigger="Edit" title="Edit task"><TaskForm task={task} teams={data.teams.map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }))} members={data.members} /></FormDialog>
            <ActionButton action={archiveTaskAction} values={{ id: task.id }} variant="outline" size="sm" confirm="Archive this task? It disappears from every list.">Archive</ActionButton>
          </>
        )}
      </PageTitle>
      <div className="flex flex-wrap gap-1.5">
        <StatusTag value={task.status} /><StatusTag value={task.priority} /><Tag>{task.type === "video_edit" ? "Video edit" : "General"}</Tag>
        <Tag tone={isOverdue(task, data.today) ? "bad" : "muted"}>{task.dueDate ? `Due ${formatDate(task.dueDate)}` : "No due date"}</Tag>
      </div>
      {task.description && <Section title="Description"><p className="whitespace-pre-wrap">{task.description}</p></Section>}
      <Section title="Google Drive links">
        <div className="grid gap-4">
          {links.length === 0 && <Empty>{task.type === "video_edit" ? "Add a Drive link before you complete this video edit." : "There are no links yet."}</Empty>}
          <ul className="grid gap-2">
            {links.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all underline underline-offset-4">{l.label ?? l.url}</a>
                {(canManage || l.addedBy === user.id) && <ActionButton action={removeLinkAction} values={{ id: l.id }} variant="ghost" size="sm" confirm="Remove this link?">Remove</ActionButton>}
              </li>
            ))}
          </ul>
          <ActionForm action={addLinkAction} submit="Add link">
            <input type="hidden" name="taskId" value={task.id} />
            <Field label="Drive link" name="url" type="url" placeholder="https://drive.google.com/…" required maxLength={2000} hint={canManage ? "Only links on drive.google.com" : "Share the file with your manager in Drive first, or they cannot open it."} />
            <Field label="Name (optional)" name="label" maxLength={100} />
          </ActionForm>
        </div>
      </Section>
      <Section title="Comments">
        <div className="grid gap-4">
          {comments.length === 0 && <Empty>There are no comments yet.</Empty>}
          <ul className="grid gap-3">
            {comments.map((c) => (
              <li key={c.id} className="rounded-lg bg-muted p-3">
                <p className="text-xs text-muted-foreground">{nameOf(c.authorId)}, {formatDateTime(c.createdAt, tz)}</p>
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
              </li>
            ))}
          </ul>
          <ActionForm action={addCommentAction} submit="Add comment">
            <input type="hidden" name="taskId" value={task.id} />
            <TextField label="Comment" name="body" required maxLength={5000} />
          </ActionForm>
        </div>
      </Section>
      <Section title="Status history">
        <ul className="grid gap-2 text-sm">
          {history.map((h) => <li key={h.id} className="flex flex-wrap items-center gap-2"><StatusTag value={h.toStatus} /> {nameOf(h.changedBy)}, {formatDateTime(h.changedAt, tz)}</li>)}
        </ul>
      </Section>
    </>
  );
}
