import { Building2, Clock, Coffee, Laptop, LogOut, Network, Palmtree, Users } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageTitle, Section, Stat, StatGrid, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { liveBoard } from "@/features/attendance/service";
import { LiveBoard } from "@/features/attendance/views";
import { listDepartments, listSignups, listTeams, listUsers } from "@/features/people/service";
import { requireUser } from "@/lib/session";

export default async function AdminDashboard() {
  const user = await requireUser("admin");
  const data = await withUser(user.id, async (tx) => ({
    ...(await liveBoard(tx)), departments: await listDepartments(tx), teams: await listTeams(tx), users: await listUsers(tx), signups: await listSignups(tx),
  }));
  const staff = data.users.filter((u) => !u.profile.deactivatedAt);
  const n = (status: string) => data.board.filter((r) => r.status === status).length;
  return (
    <>
      <AutoRefresh />
      <PageTitle title="Dashboard" description="Updates every 30 seconds." />
      {data.signups.length > 0 && (
        <p className="rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-sm">
          {data.signups.length === 1 ? "1 person is" : `${data.signups.length} people are`} waiting for approval. <TextLink href="/admin/users">Review</TextLink>
        </p>
      )}
      <StatGrid>
        <Stat icon={Building2} label="Departments" value={data.departments.length} />
        <Stat icon={Network} label="Teams" value={data.teams.length} />
        <Stat icon={Users} label="Staff" value={staff.length} hint={`${data.board.length} employee(s)`} />
        <Stat icon={Palmtree} label="On leave today" value={n("on_leave")} />
        <Stat icon={Laptop} label="Working now" value={n("working")} />
        <Stat icon={Coffee} label="On break" value={n("on_break")} />
        <Stat icon={LogOut} label="Checked out" value={n("checked_out")} />
        <Stat icon={Clock} label="Not checked in" value={n("not_checked_in")} />
      </StatGrid>
      <Section title="Live board"><LiveBoard rows={data.board} timezone={data.timezone} /></Section>
    </>
  );
}
