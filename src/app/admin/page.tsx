import { AutoRefresh } from "@/components/auto-refresh";
import { PageTitle, Section, Stat, StatGrid } from "@/components/page";
import { withUser } from "@/db/client";
import { liveBoard } from "@/features/attendance/service";
import { LiveBoard } from "@/features/attendance/views";
import { listDepartments, listTeams, listUsers } from "@/features/people/service";
import { requireUser } from "@/lib/session";

export default async function AdminDashboard() {
  const user = await requireUser("admin");
  const data = await withUser(user.id, async (tx) => ({
    ...(await liveBoard(tx)), departments: await listDepartments(tx), teams: await listTeams(tx), users: await listUsers(tx),
  }));
  const staff = data.users.filter((u) => !u.profile.deactivatedAt);
  const n = (status: string) => data.board.filter((r) => r.status === status).length;
  return (
    <>
      <AutoRefresh />
      <PageTitle title="Dashboard" description="Updates every 30 seconds." />
      <StatGrid>
        <Stat label="Departments" value={data.departments.length} />
        <Stat label="Teams" value={data.teams.length} />
        <Stat label="Staff" value={staff.length} hint={`${data.board.length} employee(s)`} />
        <Stat label="On leave today" value={n("on_leave")} />
        <Stat label="Working now" value={n("working")} />
        <Stat label="On break" value={n("on_break")} />
        <Stat label="Checked out" value={n("checked_out")} />
        <Stat label="Not checked in" value={n("not_checked_in")} />
      </StatGrid>
      <Section title="Live board"><LiveBoard rows={data.board} timezone={data.timezone} /></Section>
    </>
  );
}
