import { CalendarRange, Clock, ListTodo, UserCheck } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Avatar, DataTable, Section, Stat, StatGrid, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { attendanceDays, corrections, liveBoard, loginHistory, sessionsBetween, totalsOf } from "@/features/attendance/service";
import { CorrectionList, CorrectSession, DayTable, LoginHistory, SessionTable, TasksToday } from "@/features/attendance/views";
import { balances, currentLeaveYear, leaveToDecide, listLeave } from "@/features/leave/service";
import { LeaveDecisions, LeaveTable } from "@/features/leave/views";
import { ReportFilterForm } from "@/features/reports/filter-form";
import { parseFilter } from "@/features/reports/service";
import { isOverdue, listTasks, timeByDay } from "@/features/tasks/service";
import type { CurrentUser } from "@/lib/session";
import { addDays, formatDate, formatDuration, formatTime, startOfMonth } from "@/lib/time";
import { personDetails } from "./service";

/** Everything about one person, for an admin or the manager of their team. Row-level security hides anyone else. */
export async function PersonPage({ viewer, id, params }: { viewer: CurrentUser; id: string; params: Record<string, string> }) {
  if (!z.uuid().safeParse(id).success || (viewer.role === "manager" && id === viewer.id)) notFound();
  const isAdmin = viewer.role === "admin";
  const data = await withUser(viewer.id, async (tx) => {
    const person = await personDetails(tx, id);
    if (!person) return null;
    const logins = await loginHistory(tx, 20, id);
    if (person.profile.role === "admin") return { person, logins, work: null };
    const { board, now, today, timezone } = await liveBoard(tx, { userId: id });
    const month = startOfMonth(today);
    const { filter, error } = parseFilter({ from: addDays(today, -29), to: today, ...params }, today);
    const { from, to } = filter;
    return {
      person, logins,
      work: {
        live: board[0], now, filter, error, today, sessions: (await sessionsBetween(tx, from, to, id)).reverse(), timezone,
        month: totalsOf(await attendanceDays(tx, month, today, { userId: id })),
        days: (await attendanceDays(tx, from, to, { userId: id })).reverse(),
        balances: await balances(tx, id, await currentLeaveYear(tx)), leave: await listLeave(tx, { userId: id, limit: 100 }),
        waiting: (await leaveToDecide(tx, viewer)).filter((l) => l.request.userId === id),
        corrections: await corrections(tx, { userId: id }), tasks: await listTasks(tx, { assigneeId: id, recent: true }),
        time: await timeByDay(tx, { from, to, userId: id }, timezone),
      },
    };
  });
  if (!data) notFound();
  const { person: { profile, managed, managers, team, department }, work } = data;
  const base = isAdmin ? "/admin/users" : "/manager/team";
  const facts: [string, string][] = [
    ["Email", profile.email], ["Phone", profile.phone ?? "–"],
    ...(profile.role === "employee" ? [["Department", department ?? "–"], ["Team", team ?? "–"], ["Manager", managers.join(", ") || "The admin"]] as [string, string][] : []),
    ...(profile.role === "manager" ? [["Manages", managed.map((m) => `${m.department}: ${m.team}`).join(", ") || "No team"]] as [string, string][] : []),
    ["Joined", formatDate(profile.joiningDate)],
  ];
  const month = work?.month;
  const spent = [...Map.groupBy(work?.time ?? [], (t) => t.taskId).values()].map((rows) => ({ ...rows[0]!, ms: rows.reduce((n, r) => n + r.ms, 0) })).toSorted((a, b) => b.ms - a.ms);
  const open = work?.tasks.filter((t) => t.task.status !== "completed") ?? [];
  return (
    <>
      <p className="text-sm"><TextLink href={base}>{isAdmin ? "All users" : "My team"}</TextLink></p>
      <div className="grid gap-5 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={profile.name} className="size-14 text-lg" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{profile.name}</h1>
            <p className="mt-1 flex flex-wrap gap-2"><Tag tone="info"><span className="capitalize">{profile.role}</span></Tag>{profile.deactivatedAt ? <Tag tone="bad">Deactivated</Tag> : work?.live && <StatusTag value={work.live.status} />}</p>
          </div>
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium break-words">{value}</dd></div>)}
        </dl>
      </div>
      {work && month && (
        <>
          <StatGrid>
            <Stat icon={Clock} label="Today" value={formatDuration(work.live?.workedMs ?? 0)} hint={work.live?.checkInAt ? `In ${formatTime(work.live.checkInAt, work.timezone)}, out ${formatTime(work.live.checkOutAt, work.timezone)}, ${work.live.breakCount} break(s)` : "Not checked in"} tone="green" />
            <Stat icon={CalendarRange} label="This month" value={formatDuration(month.workedMs)} hint={`${month.late} late arrival(s)`} />
            <Stat icon={UserCheck} label="Days present" value={month.present} hint={`${month.absent} absent this month`} tone="blue" />
            <Stat icon={ListTodo} label="Open tasks" value={open.length} hint={`${open.filter((t) => isOverdue(t.task, work.today)).length} overdue`} tone="amber" />
          </StatGrid>
          {work.live && work.live.tasks.length > 0 && <Section title="Tasks today"><TasksToday tasks={work.live.tasks} href={`/${viewer.role}/tasks`} /></Section>}
          {work.waiting.length > 0 && <Section title="Leave waiting for a decision"><LeaveDecisions items={work.waiting} isAdmin={isAdmin} base={base} /></Section>}
          <Section title="Leave balance">
            <DataTable head={["Type", "Days left", "Used", "Waiting"]} empty="There are no leave types." rows={work.balances.map((b) => ({ key: b.type.id, cells: [b.type.name, b.balance ?? "No limit", b.used, b.pending] }))} />
          </Section>
          <Section title="Leave requests and approvals"><LeaveTable items={work.leave} admin={isAdmin} timezone={work.timezone} /></Section>
          <ReportFilterForm filter={work.filter} error={work.error} />
          {profile.role === "employee" && (
            <Section title="Time on tasks" description={`${formatDuration(spent.reduce((n, t) => n + t.ms, 0))} in this period`}>
              <DataTable head={["Task", "Project", "Time"]} empty="No time was recorded on tasks in this period." rows={spent.map((t) => ({ key: t.taskId, cells: [<TextLink key="l" href={`/${viewer.role}/tasks/${t.taskId}`}>{t.task}</TextLink>, t.project ?? "–", formatDuration(t.ms)] }))} />
            </Section>
          )}
          <Section title="Attendance by day"><DayTable days={work.days.map((d) => ({ ...d, name: undefined }))} timezone={work.timezone} /></Section>
          <Section title="Check-in and check-out times">
            <SessionTable
              sessions={work.sessions} timezone={work.timezone} now={work.now} empty="There are no sessions in this period."
              action={isAdmin ? (s) => <CorrectSession session={s} userId={id} name={profile.name} timezone={work.timezone} /> : undefined}
            />
          </Section>
          {work.corrections.length > 0 && <Section title="Attendance corrections"><CorrectionList items={work.corrections} timezone={work.timezone} mode="view" /></Section>}
          <Section title="Tasks">
            <DataTable head={["Task", "Team", "Priority", "Status", "Due"]} empty="There are no tasks." rows={work.tasks.map(({ task, team: taskTeam }) => ({
              key: task.id,
              cells: [
                <TextLink key="l" href={`/${viewer.role}/tasks/${task.id}`}>{task.title}</TextLink>, taskTeam, <StatusTag key="p" value={task.priority} />, <StatusTag key="s" value={task.status} />,
                <span key="d" className="flex gap-1.5">{formatDate(task.dueDate)}{isOverdue(task, work.today) && <Tag tone="bad">Overdue</Tag>}</span>,
              ],
            }))} />
          </Section>
        </>
      )}
      <Section title="Last sign-ins and sign-outs"><LoginHistory items={data.logins} timezone={viewer.timezone} /></Section>
    </>
  );
}
