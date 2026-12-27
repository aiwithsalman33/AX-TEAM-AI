import type { tasks } from "@/db/schema";

/** The steps of a task. The database enforces the same rules; these decide what a page offers. */

export type TaskStatus = typeof tasks.$inferSelect.status;
export type TaskType = typeof tasks.$inferSelect.type;
export type TaskPriority = typeof tasks.$inferSelect.priority;

export const STATUSES: TaskStatus[] = ["backlog", "todo", "in_progress", "in_review", "completed"];
/** The backlog has its own page, so the board starts with the planned work. */
export const BOARD: TaskStatus[] = STATUSES.slice(1);
export const STATUS_LABEL: Record<TaskStatus, string> = { backlog: "Backlog", todo: "To do", in_progress: "In progress", in_review: "In review", completed: "Done" };
export const TYPE_LABEL: Record<TaskType, string> = { general: "Task", story: "Story", bug: "Bug", video_edit: "Video edit" };
export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

export const taskKey = (number: number) => `AX-${number}`;

/** `manages`: an admin, or a manager of the task's team. `own`: the task is assigned to this person. */
export type Viewer = { admin: boolean; manages: boolean; own: boolean };

/** Where this person may move the task: one step forward, and any step back for a manager. */
export function movesFrom(status: TaskStatus, { admin, manages, own }: Viewer): TaskStatus[] {
  const at = STATUSES.indexOf(status);
  const next = STATUSES[at + 1];
  const forward = next === undefined ? false
    : next === "todo" ? manages
    : next === "completed" ? manages && (admin || !own) // nobody approves their own work
    : manages || own;
  return [...(manages ? STATUSES.slice(0, at) : []), ...(forward ? [next!] : [])];
}

/** What happens next, for the page of a task. */
export const NEXT_STEP: Record<TaskStatus, string> = {
  backlog: "A manager moves it to To do when it is planned.",
  todo: "The assignee starts the work.",
  in_progress: "The assignee finishes every stage, then sends it for review.",
  in_review: "A manager or admin approves it, or asks for changes.",
  completed: "The work is approved. A manager can reopen it.",
};

/** What a page shows of a task. Plain values, so the board can receive it in the browser. */
export type Issue = {
  id: string; key: string; title: string; type: TaskType; priority: TaskPriority; status: TaskStatus; due: string | null; overdue: boolean;
  assignee: string | null; team: string | null; project: string | null; stagesDone: number; stages: number; ms: number; running: boolean;
  moves: TaskStatus[]; /** This person can record time on it now. */ timer: boolean;
};
