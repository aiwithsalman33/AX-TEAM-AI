import { ActionButton } from "@/components/action-form";
import { pauseTaskAction, setTaskStatusAction, startTaskAction } from "./actions";
import type { TaskStatus } from "./service";

/** The assignee starts and pauses the time. Managers only move the task. */
export function StatusButtons({ id, status, canManage, running }: { id: string; status: TaskStatus; canManage: boolean; running: boolean }) {
  const button = (to: TaskStatus, label: string, variant?: "outline") => (
    <ActionButton action={setTaskStatusAction} values={{ id, status: to }} size="sm" variant={variant}>{label}</ActionButton>
  );
  if (canManage) {
    if (status === "todo") return button("in_progress", "Move to in progress", "outline");
    if (status === "in_progress") return <>{button("completed", "Mark completed", "outline")}{button("todo", "Back to to do", "outline")}</>;
    return button("in_progress", "Reopen", "outline");
  }
  if (status === "completed") return null;
  if (status === "todo") return <ActionButton action={startTaskAction} values={{ id }} size="sm">Start</ActionButton>;
  return (
    <>
      {running
        ? <ActionButton action={pauseTaskAction} size="sm" variant="outline">Pause</ActionButton>
        : <ActionButton action={startTaskAction} values={{ id }} size="sm">Continue</ActionButton>}
      {button("completed", "Mark completed", "outline")}
    </>
  );
}
