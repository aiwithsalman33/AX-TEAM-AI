import type { Metadata } from "next";
import { PageTitle, Section } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { leaveToDecide } from "@/features/leave/service";
import { LeaveCalendar, LeaveDecisions, MyLeave, parseMonth } from "@/features/leave/views";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Leave" };

export default async function ManagerLeave({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("manager");
  const { waiting, today } = await withUser(user.id, async (tx) => ({ waiting: await leaveToDecide(tx, user), ...(await clock(tx)) }));
  return (
    <>
      <PageTitle title="Leave" />
      <Section title="Waiting for your decision"><LeaveDecisions items={waiting} isAdmin={false} /></Section>
      <LeaveCalendar user={user} month={parseMonth((await searchParams).month, today)} />
      <PageTitle title="My own leave" description="An admin approves your requests." />
      <MyLeave user={user} />
    </>
  );
}
