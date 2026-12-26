import type { Metadata } from "next";
import { ActionButton, FormDialog } from "@/components/action-form";
import { DataTable, PageTitle, Person, Section, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { deleteUserAction, rejectSignupAction, setActiveAction } from "@/features/people/actions";
import { listSignups, listTeams, listUsers } from "@/features/people/service";
import { SetPasswordForm, UserForm } from "@/features/people/user-form";
import { requireUser } from "@/lib/session";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const user = await requireUser("admin");
  const { users, signups, teams, today } = await withUser(user.id, async (tx) => ({ users: await listUsers(tx), signups: await listSignups(tx), teams: await listTeams(tx), ...(await clock(tx)) }));
  const options = teams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }));
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name;
  return (
    <>
      <PageTitle title="Users"><FormDialog trigger="New user" title="New user" variant="default" size="default"><UserForm teams={options} today={today} /></FormDialog></PageTitle>
      {signups.length > 0 && (
        <Section title={`${signups.length} waiting for approval`}>
          <DataTable
            head={["Name", "Email", "Phone", "Requested", ""]} empty=""
            rows={signups.map((r) => ({
              key: r.id,
              cells: [
                r.name, r.email, r.phone ?? "–", formatDateTime(r.createdAt, user.timezone),
                <span key="a" className="flex w-44 flex-wrap gap-2">
                  <FormDialog trigger="Approve" title={`Approve ${r.name}`} variant="default"><UserForm request={r} teams={options} today={today} /></FormDialog>
                  <ActionButton action={rejectSignupAction} values={{ id: r.id }} variant="outline" size="sm" confirm={`Reject the request of ${r.name}? It is deleted.`}>Reject</ActionButton>
                </span>,
              ],
            }))}
          />
        </Section>
      )}
      <Section title={`${users.filter((u) => !u.profile.deactivatedAt).length} active`}>
        <DataTable
          head={["Name", "Role and team", "Status", ""]} empty="There are no users."
          rows={users.map(({ profile: p, team, managedTeamIds }) => ({
            key: p.userId,
            cells: [
              <Person key="n" name={p.name} detail={p.email} href={`/admin/users/${p.userId}`} />,
              <span key="r" className="block max-w-56 whitespace-normal"><span className="capitalize">{p.role}</span><span className="block text-xs text-muted-foreground">{p.role === "manager" ? managedTeamIds.map(teamName).filter(Boolean).join(", ") || "No team yet" : team}</span></span>,
              p.deactivatedAt ? <Tag key="s">Deactivated</Tag> : p.mustChangePassword ? <Tag key="s" tone="warn">Temporary password</Tag> : <Tag key="s" tone="good">Active</Tag>,
              <span key="a" className="flex justify-end gap-1">
                <FormDialog trigger="Edit" title={`Edit ${p.name}`}><UserForm user={{ ...p, id: p.userId, managedTeamIds }} teams={options} today={today} /></FormDialog>
                {p.deactivatedAt
                  ? <ActionButton action={setActiveAction} values={{ id: p.userId, active: "on" }} variant="outline" size="sm">Reactivate</ActionButton>
                  : (
                    <>
                      <FormDialog trigger="Set password" variant="ghost" title={`Set the password of ${p.name}`}><SetPasswordForm id={p.userId} /></FormDialog>
                      {p.userId !== user.id && <ActionButton action={setActiveAction} values={{ id: p.userId }} variant="ghost" size="sm" confirm={`Deactivate ${p.name}? This signs them out immediately.`}>Deactivate</ActionButton>}
                    </>
                  )}
                {p.userId !== user.id && <ActionButton action={deleteUserAction} values={{ id: p.userId }} variant="ghost" size="sm" buttonClassName="text-destructive hover:text-destructive" confirm={`Delete ${p.name} for good? This cannot be undone. It only works for users without attendance, leave or task records.`}>Delete</ActionButton>}
              </span>,
            ],
          }))}
        />
      </Section>
    </>
  );
}
