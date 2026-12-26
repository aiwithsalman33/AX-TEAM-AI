import { Clock, Coffee, Inbox, Laptop, LogOut, Network, Palmtree, Users } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { DataTable, Section, Stat, StatGrid, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { corrections, liveBoard } from "@/features/attendance/service";
import { CorrectionList, LiveBoard } from "@/features/attendance/views";
import { awaySoon, leaveToDecide } from "@/features/leave/service";
import { AwayList, LeaveDecisions } from "@/features/leave/views";
import { listDepartments, listSignups, listTeams } from "@/features/people/service";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";

export default async function AdminDashboard() {
  const user = await requireUser("admin");
  const data = await withUser(user.id, async (tx) => {
    const live = await liveBoard(tx);
    return {
      ...live, departments: await listDepartments(tx), teams: await listTeams(tx), signups: await listSignups(tx),
      leave: await leaveToDecide(tx, user), pending: await corrections(tx, { pendingOnly: true }), away: await awaySoon(tx, live.today),
    };
  });
  const { board, today, timezone, leave, pending, signups, teams } = data;
  const count = (rows: typeof board, ...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length;
  return (
    <>
      <AutoRefresh />
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-linear-to-r from-violet-700 to-violet-500 px-6 py-7 text-white shadow-sm">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Hello, {user.name}</h1>
          <p className="mt-1 text-sm text-violet-100">{formatDate(today)}. This page updates every 30 seconds.</p>
        </div>
        <p className="text-right"><span className="text-3xl font-semibold tabular-nums">{count(board, "working", "on_break")} of {board.length}</span><span className="block text-sm text-violet-100">people at work now</span></p>
      </div>
      {signups.length > 0 && (
        <p className="rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-sm">
          {signups.length === 1 ? "1 person is" : `${signups.length} people are`} waiting for approval. <TextLink href="/admin/users">Review</TextLink>
        </p>
      )}
      <StatGrid>
        <Stat icon={Laptop} label="Working" value={count(board, "working")} tone="green" />
        <Stat icon={Coffee} label="On break" value={count(board, "on_break")} tone="amber" />
        <Stat icon={LogOut} label="Checked out" value={count(board, "checked_out")} />
        <Stat icon={Clock} label="Not checked in" value={count(board, "not_checked_in", "needs_correction")} tone="red" />
        <Stat icon={Palmtree} label="On leave today" value={count(board, "on_leave")} tone="blue" />
        <Stat icon={Inbox} label="Waiting for a decision" value={leave.length + pending.length} hint={`${leave.length} leave, ${pending.length} attendance`} tone="amber" />
        <Stat icon={Users} label="People" value={board.length} hint={`${board.filter((r) => r.role === "manager").length} manager(s)`} />
        <Stat icon={Network} label="Teams" value={teams.length} hint={`${data.departments.length} department(s)`} />
      </StatGrid>
      <Section title="Leave requests" action={<TextLink href="/admin/leave">All leave</TextLink>}><LeaveDecisions items={leave} isAdmin base="/admin/users" /></Section>
      {pending.length > 0 && <Section title="Attendance corrections"><CorrectionList items={pending} timezone={timezone} mode="decide" /></Section>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Away in the next 7 days"><AwayList items={data.away} today={today} base="/admin/users" /></Section>
        <Section title="Departments today" action={<TextLink href="/admin/organisation">Manage</TextLink>}>
          <DataTable head={["Department", "Teams", "People", "At work", "On leave"]} empty="There are no departments yet." rows={data.departments.map((d) => {
            const own = teams.filter((t) => t.departmentId === d.id);
            const members = board.filter((r) => own.some((t) => t.id === r.teamId));
            return { key: d.id, cells: [d.name, own.length, members.length, count(members, "working", "on_break"), count(members, "on_leave")] };
          })} />
        </Section>
      </div>
      <Section title="Everyone today" action={<TextLink href="/admin/attendance">All attendance</TextLink>}><LiveBoard rows={board} timezone={timezone} base="/admin/users" /></Section>
    </>
  );
}
