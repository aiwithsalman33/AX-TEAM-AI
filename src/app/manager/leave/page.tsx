import type { Metadata } from "next";
import { PageTitle, Section, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { allBalances, currentLeaveYear, leaveToDecide, listLeave } from "@/features/leave/service";
import { BalanceTable, LeaveCalendar, LeaveDecisions, LeaveTable, parseMonth } from "@/features/leave/views";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Leave" };

export default async function ManagerLeave({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("manager");
  const { month: requested } = await searchParams;
  const { waiting, month, requests, balances } = await withUser(user.id, async (tx) => {
    const month = parseMonth(requested, (await clock(tx)).today);
    return { month, waiting: await leaveToDecide(tx, user), requests: await listLeave(tx, { limit: 200 }), balances: await allBalances(tx, await currentLeaveYear(tx)) };
  });
  return (
    <>
      <PageTitle title="Team leave"><TextLink href="/manager/my-work">My own leave</TextLink></PageTitle>
      <Section title="Waiting for your decision"><LeaveDecisions items={waiting} isAdmin={false} base="/manager/team" /></Section>
      <LeaveCalendar user={user} month={month} />
      <Section title="Leave requests and approvals"><LeaveTable items={requests.filter((r) => r.request.userId !== user.id)} base="/manager/team" timezone={user.timezone} /></Section>
      <Section title="Leave balances"><BalanceTable balances={{ ...balances, people: balances.people.filter((p) => p.id !== user.id) }} base="/manager/team" /></Section>
    </>
  );
}
