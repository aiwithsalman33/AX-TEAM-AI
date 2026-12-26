import { AlarmClock, CalendarDays, CalendarRange, ListTodo } from "lucide-react";
import { Empty, PageTitle, Section, Stat, StatGrid, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { ClockCard } from "@/features/attendance/clock-card";
import { myDay } from "@/features/attendance/service";
import { MissedCheckOut, SessionTable } from "@/features/attendance/views";
import { myTasks, taskExtras } from "@/features/tasks/service";
import { TaskCard } from "@/features/tasks/views";
import { requireUser } from "@/lib/session";
import { formatDate, formatDuration } from "@/lib/time";

export default async function EmployeeHome() {
  const user = await requireUser("employee");
  const { day, tasks, extras } = await withUser(user.id, async (tx) => {
    const day = await myDay(tx, user.id);
    const tasks = (await myTasks(tx, user.id)).filter((t) => t.status !== "completed");
    return { day, tasks, extras: await taskExtras(tx, tasks.map((t) => t.id)) };
  });
  const { today, week, month } = day;
  // The running task first, then what is already started.
  const rank = (t: (typeof tasks)[number]) => (extras(t.id).running ? 0 : t.status === "in_progress" ? 1 : 2);
  const next = tasks.toSorted((a, b) => rank(a) - rank(b)).slice(0, 4);
  return (
    <>
      <PageTitle title={`Hello, ${user.name}`} description={formatDate(today)} />
      <MissedCheckOut dates={day.flagged} href="/employee/attendance" />
      <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <ClockCard {...day.clock} />
        <Section title="My open tasks" action={<TextLink href="/employee/tasks">All tasks</TextLink>}>
          {tasks.length === 0 ? <Empty>You have no open tasks.</Empty> : (
            <div className="grid gap-4 xl:grid-cols-2">{next.map((t) => <TaskCard key={t.id} task={t} extras={extras(t.id)} today={today} base="/employee" canManage={false} />)}</div>
          )}
        </Section>
      </div>
      <StatGrid>
        <Stat icon={CalendarDays} label="This week" value={formatDuration(week.workedMs)} hint={`${week.present} day(s) present`} />
        <Stat icon={CalendarRange} label="This month" value={formatDuration(month.workedMs)} hint={`${month.present} day(s) present`} />
        <Stat icon={AlarmClock} label="Late this month" value={month.late} tone="amber" />
        <Stat icon={ListTodo} label="Open tasks" value={tasks.length} tone="blue" />
      </StatGrid>
      <Section title="Today's sessions"><SessionTable sessions={day.sessions} timezone={day.timezone} now={day.now} empty="You have not checked in today." /></Section>
    </>
  );
}
