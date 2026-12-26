import { ActionButton } from "@/components/action-form";
import { setTaskStatusAction } from "./actions";
import type { TaskStatus } from "./service";

export function StatusButtons({ id, status, canManage }: { id: string; status: TaskStatus; canManage: boolean }) {
  const button = (to: TaskStatus, label: string, variant?: "outline") => (
    <ActionButton action={setTaskStatusAction} values={{ id, status: to }} size="sm" variant={variant}>{label}</ActionButton>
  );
  if (status === "todo") return button("in_progress", "Start");
  if (status === "in_progress") return <>{button("completed", "Mark completed")}{canManage && button("todo", "Back to to do", "outline")}</>;
  return canManage ? button("in_progress", "Reopen", "outline") : null;
}
