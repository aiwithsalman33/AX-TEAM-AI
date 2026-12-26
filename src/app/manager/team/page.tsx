import type { Metadata } from "next";
import { AutoRefresh } from "@/components/auto-refresh";
import { DataTable, Empty, PageTitle, Person, Section, StatusTag, Tag, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { liveBoard } from "@/features/attendance/service";
import { allBalances, currentLeaveYear } from "@/features/leave/service";
import { listTeams } from "@/features/people/service";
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
      <AutoRefresh />
      <PageTitle title="My team" description="The departments and teams you manage. Choose a name to see attendance, leave and tasks." />
      {teams.length === 0 && <Section title="No team yet"><Empty>Ask an admin to assign a team to you.</Empty></Section>}
      {[...Map.groupBy(teams, (t) => t.department)].map(([department, own]) => (
        <section key={department} aria-label={department} className="grid gap-3">
          <h2 className="text-lg font-semibold">{department}</h2>
          {own.map((team) => (
            <Section key={team.id} title={`${team.name} (${team.members})`} action={<TextLink href={`/manager/tasks?team=${team.id}`}>Team tasks</TextLink>}>
              <DataTable
                head={["Name", "Phone", "Today", "Check in", "Check out", "Hours today", "Open tasks", "Leave left"]} empty="This team has no members yet."
                rows={board.filter((p) => p.teamId === team.id).map((p) => {
                  const open = tasks.filter((t) => t.task.assigneeId === p.id && t.task.status !== "completed");
                  const overdue = open.filter((t) => isOverdue(t.task, today)).length;
                  return {
                    key: p.id,
                    cells: [
                      <Person key="n" name={p.name} detail={p.email} href={`/manager/team/${p.id}`} />, p.phone ?? "–", <StatusTag key="s" value={p.status} />,
                      formatTime(p.checkInAt, timezone), formatTime(p.checkOutAt, timezone), formatDuration(p.workedMs),
                      <span key="t" className="flex gap-1.5">{open.length}{overdue > 0 && <Tag tone="bad">{overdue} overdue</Tag>}</span>, leaveLeft(p.id) || "–",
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
