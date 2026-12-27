"use client";

import { ChevronDown, Pause, Play } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { ActionButton } from "@/components/action-form";
import { useHydrated } from "@/components/use-hydrated";
import { pauseTaskAction, setTaskStatusAction, startTaskAction } from "./actions";
import { STATUS_STYLE } from "./issue";
import { type Issue, STATUS_LABEL, STATUSES, type TaskStatus } from "./workflow";

/** Moves a task and says so. The rules of the database decide; a refusal is shown as it is. */
export async function moveTask(id: string, status: TaskStatus) {
  const data = new FormData();
  data.set("id", id);
  data.set("status", status);
  try {
    const result = await setTaskStatusAction(null, data);
    if (result?.ok) toast.success(result.message);
    else toast.error(result?.message ?? "The task was not moved.");
  } catch {
    toast.error("The server could not be reached. Check your connection and try again.");
  }
}

/** The status as a coloured menu. It offers only the steps that this person may take. */
export function StatusSelect({ issue, onMove }: { issue: Pick<Issue, "id" | "key" | "status" | "moves">; onMove?: (to: TaskStatus) => void }) {
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [status, setStatus] = useOptimistic(issue.status);
  const style = `rounded-sm text-xs font-semibold ${STATUS_STYLE[status]}`;
  if (issue.moves.length === 0) return <span className={`inline-flex h-6 items-center px-2 whitespace-nowrap ${style}`}>{STATUS_LABEL[status]}</span>;
  return (
    <span className="relative inline-flex">
      <select
        aria-label={`Status of ${issue.key}`} value={status} disabled={!hydrated || pending}
        onChange={(e) => {
          const to = e.target.value as TaskStatus;
          if (onMove) return onMove(to);
          start(async () => {
            setStatus(to);
            await moveTask(issue.id, to);
          });
        }}
        className={`h-6 cursor-pointer appearance-none pr-6 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${style}`}
      >
        {STATUSES.filter((s) => s === status || s === issue.status || issue.moves.includes(s)).map((s) => <option key={s} value={s} className="bg-[Canvas] text-[CanvasText]">{STATUS_LABEL[s]}</option>)}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2" />
    </span>
  );
}

/** Starts and pauses the time of the assignee. */
export function TimerButton({ issue }: { issue: Pick<Issue, "id" | "status" | "running" | "timer"> }) {
  if (!issue.timer) return null;
  if (issue.running) return <ActionButton action={pauseTaskAction} size="xs" variant="outline"><Pause aria-hidden />Pause</ActionButton>;
  return <ActionButton action={startTaskAction} values={{ id: issue.id }} size="xs"><Play aria-hidden />{issue.status === "todo" ? "Start" : "Continue"}</ActionButton>;
}
