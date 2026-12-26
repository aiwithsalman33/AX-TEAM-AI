import { Circle, CircleCheck, Clock, Trash2 } from "lucide-react";
import { ActionButton, ActionForm } from "@/components/action-form";
import { TextField } from "@/components/fields";
import { Avatar, Empty, Progress, StatusTag, Tag, TextLink } from "@/components/page";
import { formatDate, formatDateTime, formatDuration } from "@/lib/time";
import { addStagesAction, removeStageAction, setStageAction } from "./actions";
import { isOverdue, type TaskExtras, type TaskStatus } from "./service";
import { StatusButtons } from "./status-buttons";

export const doneStages = ({ stages }: TaskExtras) => stages.filter((s) => s.doneAt).length;

export const TimeSpent = ({ extras: { ms, running } }: { extras: Pick<TaskExtras, "ms" | "running"> }) => (
  <span className={`inline-flex items-center gap-1.5 text-xs tabular-nums ${running ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>
    <Clock className="size-3.5" aria-hidden /><span className="sr-only">Time spent: </span>{formatDuration(ms)}{running && ", running"}
  </span>
);

type Card = { id: string; title: string; type: string; priority: string; dueDate: string | null; status: TaskStatus };

export function TaskCard({ task, extras, today, base, canManage, assignee, team, showProject = true }: {
  task: Card; extras: TaskExtras; today: string; base: string; canManage: boolean; assignee?: string | null; team?: string | null; showProject?: boolean;
}) {
  const overdue = isOverdue(task, today);
  const done = doneStages(extras);
  return (
    <article className="grid content-start gap-3 rounded-lg border bg-card p-4">
      <div>
        {showProject && extras.project && <p className="mb-0.5 truncate text-xs text-muted-foreground">{extras.project}</p>}
        <h3 className="leading-snug break-words"><TextLink href={`${base}/tasks/${task.id}`}>{task.title}</TextLink></h3>
      </div>
      <div className="flex flex-wrap gap-1.5"><StatusTag value={task.priority} />{task.type === "video_edit" && <Tag>Video edit</Tag>}{overdue && <Tag tone="bad">Overdue</Tag>}</div>
      {extras.stages.length > 0 && <div className="grid gap-1"><span className="text-xs text-muted-foreground">{done} of {extras.stages.length} stages done</span><Progress done={done} total={extras.stages.length} label="Stages done" /></div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{task.dueDate ? `Due ${formatDate(task.dueDate)}` : "No due date"}</span><TimeSpent extras={extras} />
      </div>
      {canManage && <p className="flex items-center gap-2 text-xs text-muted-foreground">{assignee && <Avatar name={assignee} className="size-6 text-[0.625rem]" />}<span>{assignee ?? "Nobody assigned"}{team && `, ${team}`}</span></p>}
      {(canManage || task.status !== "completed") && <div className="flex flex-wrap gap-2 border-t pt-3"><StatusButtons id={task.id} status={task.status} canManage={canManage} running={extras.running} /></div>}
    </article>
  );
}

/** The stages of a task, with who finished each one and when. */
export function StageList({ taskId, stages, locked, mayRemove, nameOf, timezone }: {
  taskId: string; stages: TaskExtras["stages"]; locked: boolean; mayRemove: (createdBy: string) => boolean; nameOf: (id: string | null) => string; timezone: string;
}) {
  return (
    <div className="grid gap-4">
      {stages.length === 0 && <Empty>There are no stages yet. Split the task into steps to show its progress.</Empty>}
      {stages.length > 0 && <Progress done={stages.filter((s) => s.doneAt).length} total={stages.length} label="Stages done" />}
      <ol className="divide-y">
        {stages.map((s) => {
          const Icon = s.doneAt ? CircleCheck : Circle;
          return (
            <li key={s.id} className="flex items-center gap-2 py-2">
              {locked
                ? <Icon className={`mx-2 size-5 ${s.doneAt ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`} aria-hidden />
                : (
                  <ActionButton action={setStageAction} values={{ id: s.id, ...(s.doneAt ? {} : { done: "on" }) }} variant="ghost" size="icon">
                    <Icon className={`size-5 ${s.doneAt ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`} aria-hidden /><span className="sr-only">{s.doneAt ? "Reopen" : "Finish"} stage: {s.title}</span>
                  </ActionButton>
                )}
              <span className="min-w-0 flex-1">
                <span className={`block break-words ${s.doneAt ? "text-muted-foreground line-through" : ""}`}>{s.title}</span>
                {s.doneAt && <span className="block text-xs text-muted-foreground">Done by {nameOf(s.doneBy)}, {formatDateTime(s.doneAt, timezone)}</span>}
              </span>
              {!locked && mayRemove(s.createdBy) && (
                <ActionButton action={removeStageAction} values={{ id: s.id }} variant="ghost" size="icon" confirm={`Remove the stage "${s.title}"?`}><Trash2 className="size-4 text-muted-foreground" aria-hidden /><span className="sr-only">Remove stage: {s.title}</span></ActionButton>
              )}
            </li>
          );
        })}
      </ol>
      {!locked && (
        <ActionForm action={addStagesAction} submit="Add stages" variant="outline" size="sm" className="grid justify-items-start gap-3 [&>div]:w-full">
          <input type="hidden" name="taskId" value={taskId} />
          <TextField label="New stages" name="stages" required rows={2} maxLength={5000} hint="Write one stage per line." />
        </ActionForm>
      )}
    </div>
  );
}
