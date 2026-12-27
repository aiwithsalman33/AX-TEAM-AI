import { Check, Circle, CircleCheck, Trash2 } from "lucide-react";
import { ActionButton, ActionForm } from "@/components/action-form";
import { TextField } from "@/components/fields";
import { Empty, Progress } from "@/components/page";
import { formatDateTime } from "@/lib/time";
import { addStagesAction, removeStageAction, setStageAction } from "./actions";
import type { TaskExtras } from "./service";
import { NEXT_STEP, STATUS_LABEL, STATUSES, type TaskStatus } from "./workflow";

/** Where the task is on its way from the backlog to done, and what comes next. */
export function StepBar({ status }: { status: TaskStatus }) {
  const at = STATUSES.indexOf(status);
  return (
    <div className="grid gap-2">
      <ol aria-label="Steps" className="flex items-center gap-1 overflow-x-auto pb-1">
        {STATUSES.map((s, i) => {
          const done = i < at || status === "completed";
          return (
            <li key={s} aria-current={i === at ? "step" : undefined} className="flex flex-1 items-center gap-2 last:flex-none">
              <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold ${done ? "bg-green-700 text-white" : i === at ? "bg-primary text-primary-foreground" : "bg-border text-muted-foreground"}`}>{done ? <Check className="size-3" /> : i + 1}</span>
              <span className={`text-xs whitespace-nowrap ${i === at ? "font-semibold" : "text-muted-foreground"}`}>{STATUS_LABEL[s]}</span>
              {i < STATUSES.length - 1 && <span aria-hidden className={`h-px min-w-4 flex-1 ${i < at ? "bg-green-700" : "bg-border"}`} />}
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-muted-foreground">{NEXT_STEP[status]}</p>
    </div>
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
            <li key={s.id} className="flex items-center gap-2 py-1.5">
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
