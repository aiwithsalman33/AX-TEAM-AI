import { AlarmClock, CalendarDays, CalendarRange, ListTodo } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Empty, PageTitle, Section, Stat, StatGrid, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { ClockCard } from "@/features/attendance/clock-card";
import { myDay } from "@/features/attendance/service";
import { MissedCheckOut, SessionTable } from "@/features/attendance/views";
import { isOverdue, myTasks } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";
import { formatDate, formatDuration } from "@/lib/time";

export default async function EmployeeHome() {
  const user = await requireUser("employee");
  const { day, tasks } = await withUser(user.id, async (tx) => ({
    day: await myDay(tx, user.id), tasks: (await myTasks(tx, user.id)).filter((t) => t.status !== "completed"),
  }));
  const { today, week, month } = day;
  return (
    <>
      <AutoRefresh />
      <PageTitle title={`Hello, ${user.name}`} description={formatDate(today)} />
      <MissedCheckOut dates={day.flagged} href="/employee/attendance" />
      <ClockCard {...day.clock} />
      <StatGrid>
        <Stat icon={CalendarDays} label="This week" value={formatDuration(week.workedMs)} hint={`${week.present} day(s) present`} />
        <Stat icon={CalendarRange} label="This month" value={formatDuration(month.workedMs)} hint={`${month.present} day(s) present`} />
        <Stat icon={AlarmClock} label="Late this month" value={month.late} tone="amber" />
        <Stat icon={ListTodo} label="Open tasks" value={tasks.length} />
      </StatGrid>
      <Section title="Today's sessions"><SessionTable sessions={day.sessions} timezone={day.timezone} now={day.now} empty="You have not checked in today." /></Section>
      <Section title="My open tasks" action={<TextLink href="/employee/tasks">All tasks</TextLink>}>
        {tasks.length === 0 ? <Empty>You have no open tasks.</Empty> : (
          <ul className="divide-y">
            {tasks.slice(0, 5).map((t) => (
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
