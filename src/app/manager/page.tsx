import { AlarmClock, Inbox, Laptop, Users } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { DataTable, PageTitle, Section, Stat, StatGrid, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { corrections, liveBoard } from "@/features/attendance/service";
import { LiveBoard } from "@/features/attendance/views";
import { leaveToDecide } from "@/features/leave/service";
import { listTeams } from "@/features/people/service";
import { isOverdue, listTasks } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";

export default async function ManagerDashboard() {
  const user = await requireUser("manager");
  const data = await withUser(user.id, async (tx) => ({
    ...(await liveBoard(tx)), teams: await listTeams(tx), tasks: await listTasks(tx),
    pending: (await corrections(tx, { pendingOnly: true })).length, leave: (await leaveToDecide(tx, user)).length,
  }));
  const n = (status: string) => data.board.filter((r) => r.status === status).length;
  return (
    <>
      <AutoRefresh />
      <PageTitle title="Dashboard" description="Updates every 30 seconds." />
      <StatGrid>
        <Stat icon={Users} label="My teams" value={data.teams.length} hint={`${data.board.length} member(s)`} />
        <Stat icon={Laptop} label="Working now" value={n("working")} hint={`${n("on_break")} on break`} />
        <Stat icon={AlarmClock} label="Overdue tasks" value={data.tasks.filter((t) => isOverdue(t.task, data.today)).length} />
        <Stat icon={Inbox} label="Waiting for you" value={data.pending + data.leave} hint={`${data.leave} leave, ${data.pending} attendance`} />
      </StatGrid>
      <Section title="Live board"><LiveBoard rows={data.board} timezone={data.timezone} /></Section>
      <Section title="My teams">
        <DataTable head={["Team", "Department", "Members", "Tasks"]} empty="You do not manage a team yet. Ask an admin to assign one." rows={data.teams.map((t) => ({ key: t.id, cells: [t.name, t.department, t.members, <TextLink key="l" href={`/manager/tasks?team=${t.id}`}>Open board</TextLink>] }))} />
      </Section>
    </>
  );
}
