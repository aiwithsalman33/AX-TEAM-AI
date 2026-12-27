import type { Metadata } from "next";
import { PageTitle, Section, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { MyAttendance } from "@/features/attendance/my-attendance";
import { clock } from "@/features/attendance/service";
import { MyLeave } from "@/features/leave/views";
import { IssueTable } from "@/features/tasks/issue-table";
import { listTasks, toIssues } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "My own work" };

export default async function MyWork({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("manager");
  const tasks = await withUser(user.id, async (tx) => toIssues(tx, user, await listTasks(tx, { assigneeId: user.id, recent: true }), (await clock(tx)).today));
  return (
    <>
      <MyAttendance user={user} params={await searchParams} title="My attendance" />
      <Section title="My tasks" action={<TextLink href="/manager/tasks?assignee=me">Open board</TextLink>}><IssueTable issues={tasks} base="/manager" empty="No task is assigned to you." /></Section>
      <PageTitle title="My leave" description="An admin approves your requests." />
      <MyLeave user={user} />
    </>
  );
}
