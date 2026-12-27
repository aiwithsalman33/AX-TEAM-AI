import type { Metadata } from "next";
import { TasksPage } from "@/features/tasks/tasks-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Tasks" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <TasksPage user={await requireUser("employee")} params={await searchParams} />;
}
