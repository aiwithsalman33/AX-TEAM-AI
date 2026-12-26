import type { Metadata } from "next";
import { ActionButton, FormDialog } from "@/components/action-form";
import { DataTable, PageTitle, Section, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { resetPasswordAction, setActiveAction } from "@/features/people/actions";
import { listTeams, listUsers } from "@/features/people/service";
import { UserForm } from "@/features/people/user-form";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const user = await requireUser("admin");
  const { users, teams, today } = await withUser(user.id, async (tx) => ({ users: await listUsers(tx), teams: await listTeams(tx), ...(await clock(tx)) }));
  const options = teams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }));
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name;
  return (
    <>
      <PageTitle title="Users"><FormDialog trigger="New user" title="New user" variant="default" size="default"><UserForm teams={options} today={today} /></FormDialog></PageTitle>
      <Section title={`${users.filter((u) => !u.profile.deactivatedAt).length} active`}>
        <DataTable
          head={["Name", "Email", "Role", "Team", "Joined", "Status", ""]} empty="There are no users."
          rows={users.map(({ profile: p, team, managedTeamIds }) => ({
            key: p.userId,
            cells: [
              p.name, p.email, <span key="r" className="capitalize">{p.role}</span>,
              p.role === "manager" ? managedTeamIds.map(teamName).filter(Boolean).join(", ") || <Tag key="t" tone="warn">No team</Tag> : (team ?? "–"), formatDate(p.joiningDate),
              p.deactivatedAt ? <Tag key="s">Deactivated</Tag> : p.mustChangePassword ? <Tag key="s" tone="warn">Temporary password</Tag> : <Tag key="s" tone="good">Active</Tag>,
              <span key="a" className="flex min-w-44 flex-wrap gap-2">
                <FormDialog trigger="Edit" title={`Edit ${p.name}`}><UserForm user={{ ...p, id: p.userId, managedTeamIds }} teams={options} today={today} /></FormDialog>
                {p.deactivatedAt
                  ? <ActionButton action={setActiveAction} values={{ id: p.userId, active: "on" }} variant="outline" size="sm">Reactivate</ActionButton>
                  : (
                    <>
                      <ActionButton action={resetPasswordAction} values={{ id: p.userId }} variant="outline" size="sm" confirm={`Reset the password of ${p.name}? This signs them out.`}>Reset password</ActionButton>
                      {p.userId !== user.id && <ActionButton action={setActiveAction} values={{ id: p.userId }} variant="outline" size="sm" confirm={`Deactivate ${p.name}? This signs them out immediately.`}>Deactivate</ActionButton>}
                    </>
                  )}
              </span>,
            ],
          }))}
        />
      </Section>
    </>
  );
}
