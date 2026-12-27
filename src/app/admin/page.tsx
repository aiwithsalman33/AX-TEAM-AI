import { Clock, Coffee, Inbox, Laptop, LogOut, Network, Palmtree, Users } from "lucide-react";
import { DataTable, Notice, PageTitle, Person, Section, Stat, StatGrid, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { corrections, liveBoard } from "@/features/attendance/service";
import { CorrectionList, LiveBoard } from "@/features/attendance/views";
import { awaySoon, leaveToDecide } from "@/features/leave/service";
import { AwayList, LeaveDecisions } from "@/features/leave/views";
import { listDepartments, listSignups, listTeams, managedTeams } from "@/features/people/service";
import { IssueTable } from "@/features/tasks/issue-table";
import { isOverdue, listTasks, tasksToReview, toIssues } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";
import { formatDate, formatDuration } from "@/lib/time";

export default async function AdminDashboard() {
  const user = await requireUser("admin");
  const data = await withUser(user.id, async (tx) => {
    const live = await liveBoard(tx);
    return {
      ...live, departments: await listDepartments(tx), teams: await listTeams(tx), signups: await listSignups(tx),
      leave: await leaveToDecide(tx, user), pending: await corrections(tx, { pendingOnly: true }), away: await awaySoon(tx, live.today),
      review: await toIssues(tx, user, await tasksToReview(tx, user), live.today),
      tasks: await listTasks(tx, { statuses: ["todo", "in_progress", "in_review"] }), managed: await managedTeams(tx),
    };
  });
  const { board, today, timezone, leave, pending, signups, teams, review, tasks } = data;
  const count = (rows: typeof board, ...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length;
  return (
    <>
      <PageTitle title={`Hello, ${user.name}`} description={`${formatDate(today)}. ${count(board, "working", "on_break")} of ${board.length} people are at work now.`}>
        <TextLink href="/admin/organisation">Departments and teams</TextLink>
      </PageTitle>
      {signups.length > 0 && (
        <Notice>
          <span>{signups.length === 1 ? "1 person is" : `${signups.length} people are`} waiting for approval.</span> <TextLink href="/admin/users">Review</TextLink>
        </Notice>
      )}
      <StatGrid>
        <Stat icon={Laptop} label="Working" value={count(board, "working")} tone="green" />
        <Stat icon={Coffee} label="On break" value={count(board, "on_break")} tone="amber" />
        <Stat icon={LogOut} label="Checked out" value={count(board, "checked_out")} />
        <Stat icon={Clock} label="Not checked in" value={count(board, "not_checked_in", "needs_correction")} tone="red" />
        <Stat icon={Palmtree} label="On leave today" value={count(board, "on_leave")} tone="blue" />
        <Stat icon={Inbox} label="Waiting for a decision" value={leave.length + pending.length + review.length} hint={`${review.length} task(s), ${leave.length} leave, ${pending.length} attendance`} tone="amber" />
        <Stat icon={Users} label="People" value={board.length} hint={`${board.filter((r) => r.role === "manager").length} manager(s)`} />
        <Stat icon={Network} label="Teams" value={teams.length} hint={`${data.departments.length} department(s)`} />
      </StatGrid>
      <Section title="Everyone today" action={<TextLink href="/admin/attendance">All attendance</TextLink>}><LiveBoard rows={board} timezone={timezone} base="/admin/users" /></Section>
      {review.length > 0 && <Section title="Tasks waiting for your review"><IssueTable issues={review} base="/admin" /></Section>}
      <Section title="Managers and their work" description="Choose a name for the manager's own tasks, time, attendance and leave.">
        <DataTable head={["Manager", "Teams", "Today", "Hours", "Own open tasks", "Team open tasks", "In review", "Overdue"]} empty="There are no managers yet." rows={board.filter((p) => p.role === "manager").map((m) => {
          const teamIds = data.managed.get(m.id) ?? [];
          const own = tasks.filter((t) => t.task.assigneeId === m.id);
          const led = tasks.filter((t) => teamIds.includes(t.task.teamId) && t.task.assigneeId !== m.id);
          const late = [...own, ...led].filter((t) => isOverdue(t.task, today)).length;
          return { key: m.id, cells: [
            <Person key="n" name={m.name} detail={m.email} href={`/admin/users/${m.id}`} />, teamIds.length, <StatusTag key="s" value={m.status} />, formatDuration(m.workedMs),
            <TextLink key="o" href={`/admin/tasks?view=list&assignee=${m.id}`}>{own.length}</TextLink>, led.length, led.filter((t) => t.task.status === "in_review").length, late > 0 ? <Tag key="l" tone="bad">{late}</Tag> : 0,
          ] };
        })} />
      </Section>
      <Section title="Leave requests" action={<TextLink href="/admin/leave">All leave</TextLink>}><LeaveDecisions items={leave} isAdmin base="/admin/users" /></Section>
      {pending.length > 0 && <Section title="Attendance corrections"><CorrectionList items={pending} timezone={timezone} mode="decide" /></Section>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Away in the next 7 days"><AwayList items={data.away} today={today} base="/admin/users" /></Section>
        <Section title="Departments today" action={<TextLink href="/admin/organisation">Manage</TextLink>}>
          <DataTable head={["Department", "Teams", "People", "At work", "On leave"]} empty="There are no departments yet." rows={data.departments.map((d) => {
            const own = teams.filter((t) => t.departmentId === d.id);
            const members = board.filter((r) => own.some((t) => t.id === r.teamId));
            return { key: d.id, cells: [d.name, own.length, members.length, count(members, "working", "on_break"), count(members, "on_leave")] };
          })} />
        </Section>
      </div>
    </>
  );
}
