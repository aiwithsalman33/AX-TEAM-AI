import type { Metadata } from "next";
import { TaskBoardPage } from "@/features/tasks/board-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Tasks" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <TaskBoardPage user={await requireUser("employee")} teamId={(await searchParams).team} />;
}
