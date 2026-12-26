import type { Metadata } from "next";
import { FormDialog } from "@/components/action-form";
import { DataTable, Empty, PageTitle, Person, Section, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { liveBoard } from "@/features/attendance/service";
import { Breaks, TasksToday } from "@/features/attendance/views";
import { allBalances, currentLeaveYear } from "@/features/leave/service";
import { listTeams } from "@/features/people/service";
import { InviteForm } from "@/features/people/user-form";
import { isOverdue, listTasks } from "@/features/tasks/service";
import { requireUser } from "@/lib/session";
import { formatDuration, formatTime } from "@/lib/time";

export const metadata: Metadata = { title: "My team" };

export default async function MyTeamPage() {
  const user = await requireUser("manager");
  const { board, timezone, today, teams, tasks, balances } = await withUser(user.id, async (tx) => ({
    ...(await liveBoard(tx)), teams: await listTeams(tx), tasks: await listTasks(tx, { recent: true }), balances: await allBalances(tx, await currentLeaveYear(tx)),
  }));
  const leaveLeft = (id: string) => balances.people.find((p) => p.id === id)?.days.flatMap((d, i) => (d.left === null ? [] : [`${balances.types[i]!.name} ${d.left}`])).join(", ");
  return (
    <>
      <PageTitle title="My team" description="The departments and teams you manage. Choose a name to see attendance, leave and tasks.">
        {teams.length > 0 && (
          <FormDialog trigger="Invite member" title="Invite a team member" description="Their account is ready at once. No admin approval is needed." variant="default" size="default">
            <InviteForm teams={teams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }))} today={today} />
          </FormDialog>
        )}
      </PageTitle>
      {teams.length === 0 && <Section title="No team yet"><Empty>Ask an admin to assign a team to you.</Empty></Section>}
      {[...Map.groupBy(teams, (t) => t.department)].map(([department, own]) => (
        <section key={department} aria-label={department} className="grid gap-3">
          <h2 className="text-lg font-semibold">{department}</h2>
          {own.map((team) => (
            <Section key={team.id} title={`${team.name} (${team.members})`} action={<TextLink href={`/manager/tasks?team=${team.id}`}>Team tasks</TextLink>}>
              <DataTable
                head={["Name", "Today", "Check in", "Check out", "Breaks", "Hours", "Tasks today", "Open tasks", "Leave left"]} empty="This team has no members yet."
                rows={board.filter((p) => p.teamId === team.id).map((p) => {
                  const open = tasks.filter((t) => t.task.assigneeId === p.id && t.task.status !== "completed");
                  const overdue = open.filter((t) => isOverdue(t.task, today)).length;
                  return {
                    key: p.id,
                    cells: [
                      <Person key="n" name={p.name} detail={p.email} href={`/manager/team/${p.id}`} />, <StatusTag key="s" value={p.status} />,
                      formatTime(p.checkInAt, timezone), formatTime(p.checkOutAt, timezone), <Breaks key="b" count={p.breakCount} ms={p.breakMs} />, formatDuration(p.workedMs),
                      <TasksToday key="d" tasks={p.tasks} href="/manager/tasks" />,
                      <span key="t" className="flex gap-1.5">{open.length}{overdue > 0 && <Tag tone="bad">{overdue} overdue</Tag>}</span>, <span key="l" className="block min-w-40 whitespace-normal">{leaveLeft(p.id) || "–"}</span>,
                    ],
                  };
                })}
              />
            </Section>
          ))}
        </section>
      ))}
    </>
  );
}
