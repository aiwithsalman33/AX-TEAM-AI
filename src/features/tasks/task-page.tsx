import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { Field, TextField } from "@/components/fields";
import { Avatar, Empty, Section, Tabs, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { listTeams } from "@/features/people/service";
import { projectOptions } from "@/features/projects/service";
import type { CurrentUser } from "@/lib/session";
import { formatDate, formatDateTime, formatDuration } from "@/lib/time";
import { addCommentAction, addLinkAction, archiveTaskAction, removeLinkAction, requestChangesAction, sendVideoForReviewAction, setTaskStatusAction } from "./actions";
import { StatusSelect, TimerButton } from "./controls";
import { PriorityIcon, TimeSpent, TypeIcon } from "./issue";
import { assignablePeople, canRecordTime, isOverdue, taskDetail, viewerOf } from "./service";
import { TaskForm } from "./task-form";
import { StageList, StepBar } from "./views";
import { movesFrom, STATUS_LABEL, taskKey, TYPE_LABEL } from "./workflow";

export async function TaskPage({ user, id, activity }: { user: CurrentUser; id: string; activity?: string }) {
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const detail = await taskDetail(tx, id);
    if (!detail || detail.task.archivedAt) return null;
    const viewer = (await viewerOf(tx, user))(detail.task);
    return {
      detail, viewer, ...(await clock(tx)), projects: await projectOptions(tx),
      teams: viewer.manages ? await listTeams(tx) : [], members: viewer.manages ? await assignablePeople(tx) : [],
    };
  });
  if (!data) notFound();
  const { viewer, timezone: tz } = data;
  const { task, comments, links, history, nameOf, extras, time } = data.detail;
  const base = `/${user.role}`;
  const key = taskKey(task.number);
  const moves = movesFrom(task.status, viewer);
  const issue = { id: task.id, key, status: task.status, moves, running: extras.running, timer: canRecordTime(task, user) };
  const project = data.projects.find((p) => p.id === task.projectId);
  const showHistory = activity === "history";
  const person = (userId: string | null, none: string) => userId ? <span className="flex items-center gap-2"><Avatar name={nameOf(userId)} className="size-6 text-[0.625rem]" />{nameOf(userId)}</span> : <span className="text-muted-foreground">{none}</span>;
  const facts: [string, React.ReactNode][] = [
    ["Assignee", person(task.assigneeId, "Unassigned")], ["Reporter", person(task.createdBy, "–")],
    ["Priority", <PriorityIcon key="p" priority={task.priority} label />], ["Type", <span key="t" className="flex items-center gap-1.5"><TypeIcon type={task.type} /><span aria-hidden>{TYPE_LABEL[task.type]}</span></span>],
    ["Due date", <span key="d" className="flex flex-wrap items-center gap-1.5">{formatDate(task.dueDate)}{isOverdue(task, data.today) && <Tag tone="bad">Overdue</Tag>}</span>],
    ["Project", project ? <TextLink key="l" href={`${base}/projects/${project.id}`}>{project.name}</TextLink> : task.projectId ? (extras.project ?? "Archived project") : "None"],
  ];
  return (
    <>
      <div className="grid gap-3">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Link href={`${base}/tasks`} prefetch={false} className="hover:underline">{user.role === "employee" ? "My tasks" : "Tasks"}</Link><span aria-hidden>/</span>
          {project && <><Link href={`${base}/tasks?project=${project.id}`} prefetch={false} className="hover:underline">{project.name}</Link><span aria-hidden>/</span></>}
          <span className="inline-flex items-center gap-1.5"><TypeIcon type={task.type} />{key}</span>
        </nav>
        <h1 className="text-2xl font-semibold tracking-tight break-words">{task.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <TimerButton issue={issue} />
          {task.status === "in_progress" && moves.includes("in_review") && (task.type === "video_edit" ? (
            <FormDialog trigger="Send for review" title="Send the video for review" description="Share the file with your manager in Google Drive first, or they cannot open it." size="xs">
              <ActionForm action={sendVideoForReviewAction} submit="Send">
                <input type="hidden" name="id" value={id} />
                <Field label={links.length > 0 ? "Link to the new version (optional)" : "Video link"} name="url" type="url" placeholder="https://drive.google.com/…" required={links.length === 0} maxLength={2000} hint={links.length > 0 ? "Leave it empty if the link on the task is still the right one." : "Only links on drive.google.com"} />
              </ActionForm>
            </FormDialog>
          ) : <ActionButton action={setTaskStatusAction} values={{ id, status: "in_review" }} size="xs" variant="outline">Send for review</ActionButton>)}
          {task.status === "in_review" && viewer.manages && (
            <>
              {moves.includes("completed") && <ActionButton action={setTaskStatusAction} values={{ id, status: "completed" }} size="xs">Approve</ActionButton>}
              <FormDialog trigger="Request changes" title="Request changes" description="The task goes back to In progress, and your comment says what to change." size="xs">
                <ActionForm action={requestChangesAction} submit="Send back"><input type="hidden" name="id" value={id} /><TextField label="What to change" name="note" required maxLength={2000} /></ActionForm>
              </FormDialog>
            </>
          )}
          {viewer.manages && (
            <>
              <FormDialog trigger="Edit" title={`Edit ${key}`} size="xs"><TaskForm task={task} teams={data.teams.map((t) => ({ id: t.id, label: `${t.department}: ${t.name}` }))} members={data.members} projects={data.projects} /></FormDialog>
              <ActionButton action={archiveTaskAction} values={{ id }} variant="outline" size="xs" confirm="Archive this task? It disappears from every list.">Archive</ActionButton>
            </>
          )}
        </div>
        <div className="rounded-md border p-4"><StepBar status={task.status} /></div>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="grid min-w-0 gap-6 max-lg:order-last">
          <Block title="Description"><p className={`break-words whitespace-pre-wrap ${task.description ? "" : "text-sm text-muted-foreground"}`}>{task.description ?? "There is no description."}</p></Block>
          <Block title="Stages">
            <StageList taskId={task.id} stages={extras.stages} locked={task.status === "completed"} mayRemove={(createdBy) => viewer.manages || createdBy === user.id} nameOf={nameOf} timezone={tz} />
          </Block>
          <Block title="Google Drive links">
            <div className="grid gap-4">
              {links.length === 0 && <p className="text-sm text-muted-foreground">{task.type === "video_edit" ? "Add a Drive link before you send this video edit for review." : "There are no links yet."}</p>}
              {links.length > 0 && (
                <ul className="grid gap-2">
                  {links.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all text-accent-foreground underline underline-offset-4">{l.label ?? l.url}</a>
                      {(viewer.manages || l.addedBy === user.id) && <ActionButton action={removeLinkAction} values={{ id: l.id }} variant="ghost" size="sm" confirm="Remove this link?">Remove</ActionButton>}
                    </li>
                  ))}
                </ul>
              )}
              <ActionForm action={addLinkAction} submit="Add link" variant="outline" size="sm" className="grid justify-items-start gap-3 [&>div]:w-full">
                <input type="hidden" name="taskId" value={task.id} />
                <Field label="Drive link" name="url" type="url" placeholder="https://drive.google.com/…" required maxLength={2000} hint={viewer.manages ? "Only links on drive.google.com" : "Share the file with your manager in Drive first, or they cannot open it."} />
                <Field label="Name (optional)" name="label" maxLength={100} />
              </ActionForm>
            </div>
          </Block>
          <Block title="Activity">
            <div className="grid gap-4">
              <Tabs label="Activity" items={[{ href: "?activity=comments", label: `Comments (${comments.length})`, active: !showHistory }, { href: "?activity=history", label: "History", active: showHistory }]} />
              {showHistory ? (
                <ul className="grid gap-4 text-sm">
                  {history.toReversed().map((h) => (
                    <li key={h.id} className="flex gap-3">
                      <Avatar name={nameOf(h.changedBy)} />
                      <div><p><span className="font-medium">{nameOf(h.changedBy)}</span> {h.fromStatus ? <>moved it from {STATUS_LABEL[h.fromStatus]} to <span className="font-medium">{STATUS_LABEL[h.toStatus]}</span></> : <>created it in {STATUS_LABEL[h.toStatus]}</>}</p><p className="text-xs text-muted-foreground">{formatDateTime(h.changedAt, tz)}</p></div>
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                  <ActionForm action={addCommentAction} submit="Add comment" size="sm" className="grid justify-items-start gap-3 [&>div]:w-full">
                    <input type="hidden" name="taskId" value={task.id} />
                    <TextField label="Comment" name="body" required maxLength={5000} />
                  </ActionForm>
                  {comments.length === 0 && <Empty>There are no comments yet.</Empty>}
                  <ul className="grid gap-4">
                    {comments.toReversed().map((c) => (
                      <li key={c.id} className="flex gap-3">
                        <Avatar name={nameOf(c.authorId)} />
                        <div className="min-w-0"><p className="text-sm"><span className="font-medium">{nameOf(c.authorId)}</span> <span className="text-xs text-muted-foreground">{formatDateTime(c.createdAt, tz)}</span></p><p className="break-words whitespace-pre-wrap">{c.body}</p></div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </Block>
        </div>
        <div className="grid gap-4">
          <div><StatusSelect issue={issue} /></div>
          <Section title="Details">
            <dl className="grid gap-3 text-sm">{facts.map(([label, value]) => <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words">{value}</dd></div>)}</dl>
          </Section>
          <Section title="Time spent">
            <p className="text-xl font-semibold tabular-nums">{formatDuration(extras.ms)}</p>
            {time.length === 0 && <p className="mt-1 text-sm text-muted-foreground">Nobody has worked on this yet.</p>}
            <ul className="mt-2 grid gap-2 text-sm">
              {time.map((t) => <li key={t.userId} className="flex justify-between gap-3"><span>{nameOf(t.userId)}</span><TimeSpent ms={t.ms} running={t.running} /></li>)}
            </ul>
          </Section>
          <p className="text-xs text-muted-foreground">Created {formatDateTime(task.createdAt, tz)}<br />Updated {formatDateTime(task.updatedAt, tz)}</p>
        </div>
      </div>
    </>
  );
}

const Block = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="grid gap-2"><h2 className="font-semibold">{title}</h2>{children}</section>;
