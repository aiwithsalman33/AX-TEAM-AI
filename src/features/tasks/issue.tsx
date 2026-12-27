import { Bookmark, Bug, ChevronDown, ChevronsUp, ChevronUp, Clapperboard, Clock, Equal, ListChecks, SquareCheck } from "lucide-react";
import { formatDuration } from "@/lib/time";
import { type Issue, PRIORITY_LABEL, type TaskPriority, type TaskStatus, type TaskType, TYPE_LABEL } from "./workflow";

const TYPES = {
  general: [SquareCheck, "text-blue-600 dark:text-blue-400"], story: [Bookmark, "text-green-700 dark:text-green-400"],
  bug: [Bug, "text-red-600 dark:text-red-400"], video_edit: [Clapperboard, "text-purple-600 dark:text-purple-400"],
} as const;
export function TypeIcon({ type }: { type: TaskType }) {
  const [Icon, color] = TYPES[type];
  return <span title={TYPE_LABEL[type]} className="inline-flex shrink-0"><Icon className={`size-4 ${color}`} aria-hidden /><span className="sr-only">{TYPE_LABEL[type]}</span></span>;
}

const PRIORITIES = {
  low: [ChevronDown, "text-blue-600 dark:text-blue-400"], medium: [Equal, "text-amber-600 dark:text-amber-400"],
  high: [ChevronUp, "text-red-600 dark:text-red-400"], urgent: [ChevronsUp, "text-red-700 dark:text-red-400"],
} as const;
export function PriorityIcon({ priority, label = false }: { priority: TaskPriority; label?: boolean }) {
  const [Icon, color] = PRIORITIES[priority];
  return (
    <span title={`${PRIORITY_LABEL[priority]} priority`} className="inline-flex shrink-0 items-center gap-1.5 align-middle">
      <Icon className={`size-4 ${color}`} aria-hidden /><span className={label ? undefined : "sr-only"}>{PRIORITY_LABEL[priority]}{!label && " priority"}</span>
    </span>
  );
}

export const STATUS_STYLE: Record<TaskStatus, string> = {
  backlog: "bg-slate-200 text-slate-800 dark:bg-slate-600/50 dark:text-slate-100", todo: "bg-slate-200 text-slate-800 dark:bg-slate-600/50 dark:text-slate-100",
  in_progress: "bg-blue-100 text-blue-900 dark:bg-blue-500/25 dark:text-blue-200", in_review: "bg-purple-100 text-purple-900 dark:bg-purple-500/25 dark:text-purple-200",
  completed: "bg-green-100 text-green-900 dark:bg-green-500/20 dark:text-green-200",
};

/** `compact` leaves the word "running" to the colour and to screen readers. */
export const TimeSpent = ({ ms, running, compact = false }: { ms: number; running: boolean; compact?: boolean }) => (
  <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${running ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>
    <Clock className="size-3.5" aria-hidden /><span className="sr-only">Time spent: </span>{formatDuration(ms)}{running && <span className={compact ? "sr-only" : undefined}>, running</span>}
  </span>
);

export const StageCount = ({ issue }: { issue: Pick<Issue, "stages" | "stagesDone"> }) => issue.stages === 0 ? null : (
  <span title="Stages done" className="inline-flex items-center gap-1 align-middle text-xs text-muted-foreground tabular-nums"><ListChecks className="size-3.5" aria-hidden /><span className="sr-only">Stages done: </span>{issue.stagesDone}/{issue.stages}</span>
);
