import type { Metadata } from "next";
import { TaskPage } from "@/features/tasks/task-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Task" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <TaskPage user={await requireUser("employee")} id={(await params).id} />;
}
