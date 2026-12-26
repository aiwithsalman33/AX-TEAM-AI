import { AlarmClock, CalendarDays, CalendarRange, ListTodo } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Empty, PageTitle, Section, Stat, StatGrid, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { ClockCard } from "@/features/attendance/clock-card";
import { loadSettings } from "@/features/settings/service";
import { attendanceDays, clock, flagStaleSessions, openSession, sessionsBetween } from "@/features/attendance/service";
import { sessionStatus, sessionTotals, shiftFor, shiftLengthMs } from "@/features/attendance/summary";
import { SessionTable } from "@/features/attendance/views";
import { isOverdue, myTasks } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";
import { formatDate, formatDuration, startOfMonth, startOfWeek } from "@/lib/time";

export default async function EmployeeHome() {
  const user = await requireUser("employee");
  const data = await withUser(user.id, async (tx) => {
    await flagStaleSessions(tx);
    const { now, timezone, today } = await clock(tx);
    const week = startOfWeek(today);
    const month = startOfMonth(today);
    const days = await attendanceDays(tx, week < month ? week : month, today, { userId: user.id });
    const open = await openSession(tx, user.id);
    const sessions = await sessionsBetween(tx, today, today, user.id);
    // A session that began before midnight is still today's work.
    if (open && open.workDate !== today) sessions.unshift({ ...open, userId: user.id });
    const shift = shiftFor(today, (await loadSettings(tx)).shifts);
    return { shiftMs: shift ? shiftLengthMs(shift) : 0, now, timezone, today, week, month, days, open, sessions, tasks: (await myTasks(tx, user.id)).filter((t) => t.status !== "completed") };
  });
  const { now, timezone, today, open, sessions } = data;
  const latest = sessions.at(-1);
  const totals = sessions.map((s) => sessionTotals(s, now));
  const sum = (from: string) => {
    const days = data.days.filter((d) => d.date >= from);
    return { ms: days.reduce((n, d) => n + d.workedMs, 0), present: days.filter((d) => d.kind === "present").length, late: days.filter((d) => d.late).length };
  };
  const week = sum(data.week);
  const month = sum(data.month);
  const flagged = data.days.filter((d) => d.kind === "needs_correction");

  return (
    <>
      <AutoRefresh />
      <PageTitle title={`Hello, ${user.name}`} description={formatDate(today)} />
      {flagged.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          You did not check out on {flagged.map((d) => formatDate(d.date)).join(", ")}. Those hours are not counted yet. <TextLink href="/employee/attendance">Request a correction</TextLink>
        </div>
      )}
      <ClockCard
        shiftMs={data.shiftMs}
        status={open ? sessionStatus(open) : latest?.checkOutAt ? "checked_out" : "not_checked_in"}
        workedMs={totals.reduce((n, t) => n + t.workedMs, 0)} breakMs={totals.reduce((n, t) => n + t.breakMs, 0)} loadedAt={now.toISOString()}
      />
      <StatGrid>
        <Stat icon={CalendarDays} label="This week" value={formatDuration(week.ms)} hint={`${week.present} day(s) present`} />
        <Stat icon={CalendarRange} label="This month" value={formatDuration(month.ms)} hint={`${month.present} day(s) present`} />
        <Stat icon={AlarmClock} label="Late this month" value={month.late} />
        <Stat icon={ListTodo} label="Open tasks" value={data.tasks.length} />
      </StatGrid>
      <Section title="Today's sessions"><SessionTable sessions={sessions} timezone={timezone} now={now} empty="You have not checked in today." /></Section>
      <Section title="My open tasks" action={<TextLink href="/employee/tasks">All tasks</TextLink>}>
        {data.tasks.length === 0 ? <Empty>You have no open tasks.</Empty> : (
          <ul className="divide-y">
            {data.tasks.slice(0, 5).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <TextLink href={`/employee/tasks/${t.id}`}>{t.title}</TextLink>
                <span className="flex gap-1.5">{isOverdue(t, today) && <Tag tone="bad">Overdue</Tag>}<StatusTag value={t.priority} /><StatusTag value={t.status} /></span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
