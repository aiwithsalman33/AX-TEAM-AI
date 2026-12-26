import { AlarmClock, Inbox, Laptop, Palmtree } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { DataTable, PageTitle, Section, Stat, StatGrid, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { ClockCard } from "@/features/attendance/clock-card";
import { corrections, liveBoard, myDay } from "@/features/attendance/service";
import { CorrectionList, LiveBoard, MissedCheckOut } from "@/features/attendance/views";
import { awaySoon, leaveToDecide } from "@/features/leave/service";
import { AwayList, LeaveDecisions } from "@/features/leave/views";
import { listTeams } from "@/features/people/service";
import { isOverdue, listTasks } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";

export default async function ManagerDashboard() {
  const user = await requireUser("manager");
  const data = await withUser(user.id, async (tx) => {
    const day = await myDay(tx, user.id);
    return {
      day, ...(await liveBoard(tx)), teams: await listTeams(tx), tasks: await listTasks(tx, { recent: true }), leave: await leaveToDecide(tx, user),
      pending: await corrections(tx, { pendingOnly: true, exceptUserId: user.id }), away: (await awaySoon(tx, day.today)).filter((l) => l.request.userId !== user.id),
    };
  });
  const { today, timezone, teams, leave, pending } = data;
  const board = data.board.filter((r) => r.id !== user.id);
  const n = (status: string) => board.filter((r) => r.status === status).length;
  const departments = new Set(teams.map((t) => t.department));
  return (
    <>
      <AutoRefresh />
      <PageTitle title={`Hello, ${user.name}`} description={`${formatDate(today)}. You manage ${teams.length} team(s) in ${departments.size} department(s).`} />
      <MissedCheckOut dates={data.day.flagged} href="/manager/my-work" />
      <ClockCard {...data.day.clock} compact />
      <StatGrid>
        <Stat icon={Laptop} label="Working now" value={`${n("working")} of ${board.length}`} hint={`${n("on_break")} on break`} tone="green" />
        <Stat icon={Palmtree} label="On leave today" value={n("on_leave")} hint={`${n("not_checked_in")} not checked in`} tone="blue" />
        <Stat icon={AlarmClock} label="Overdue tasks" value={data.tasks.filter((t) => isOverdue(t.task, today)).length} tone="red" />
        <Stat icon={Inbox} label="Waiting for you" value={leave.length + pending.length} hint={`${leave.length} leave, ${pending.length} attendance`} tone="amber" />
      </StatGrid>
      {leave.length > 0 && <Section title="Leave waiting for your decision"><LeaveDecisions items={leave} isAdmin={false} base="/manager/team" /></Section>}
      {pending.length > 0 && <Section title="Attendance corrections waiting for you"><CorrectionList items={pending} timezone={timezone} mode="decide" /></Section>}
      <Section title="My team now" action={<TextLink href="/manager/team">Team details</TextLink>}><LiveBoard rows={board} timezone={timezone} base="/manager/team" /></Section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="My departments and teams">
          <DataTable head={["Department", "Team", "Members", "Open tasks", ""]} empty="You do not manage a team yet. Ask an admin to assign one." rows={teams.map((t) => ({
            key: t.id,
            cells: [t.department, t.name, t.members, data.tasks.filter((x) => x.task.teamId === t.id && x.task.status !== "completed").length, <TextLink key="l" href={`/manager/tasks?team=${t.id}`}>Tasks</TextLink>],
          }))} />
        </Section>
        <Section title="Away in the next 7 days"><AwayList items={data.away} today={today} base="/manager/team" /></Section>
      </div>
    </>
  );
}
