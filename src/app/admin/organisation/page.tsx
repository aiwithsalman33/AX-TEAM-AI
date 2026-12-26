import { Building2, UserCog, Users, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { Field, SelectField } from "@/components/fields";
import { Empty, PageTitle, Person, Section, Stat, StatGrid, StatusTag, Tabs, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { liveBoard, type LiveRow } from "@/features/attendance/service";
import { saveDepartmentAction, saveTeamAction, setArchivedAction } from "@/features/people/actions";
import { listDepartments, listTeams, listUsers } from "@/features/people/service";
import { UserForm } from "@/features/people/user-form";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Departments and teams" };

function Archive({ kind, id, archived }: { kind: "department" | "team"; id: string; archived: boolean }) {
  return archived
    ? <ActionButton action={setArchivedAction} values={{ kind, id }} variant="outline" size="sm">Restore</ActionButton>
    : <ActionButton action={setArchivedAction} values={{ kind, id, archived: "on" }} variant="ghost" size="sm" confirm={`Archive this ${kind}?`}>Archive</ActionButton>;
}

const Members = ({ people }: { people: LiveRow[] }) => people.length === 0 ? <p className="text-sm text-muted-foreground">No members yet.</p> : (
  <ul className="grid gap-3">
    {people.map((p) => <li key={p.id} className="flex items-center justify-between gap-3"><Person name={p.name} href={`/admin/users/${p.id}`} /><StatusTag value={p.status} /></li>)}
  </ul>
);

export default async function OrganisationPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("admin");
  const byManager = (await searchParams).view === "managers";
  const { departments, teams, users, board, today } = await withUser(user.id, async (tx) => ({
    departments: await listDepartments(tx, true), teams: await listTeams(tx, true), users: await listUsers(tx), ...(await liveBoard(tx)),
  }));
  const activeDepartments = departments.filter((d) => !d.archivedAt);
  const activeTeams = teams.filter((t) => !t.archivedAt);
  const managers = users.filter((u) => u.profile.role === "manager" && !u.profile.deactivatedAt);
  const membersOf = (teamId: string) => board.filter((p) => p.teamId === teamId);
  const managersOf = (teamId: string) => managers.filter((m) => m.managedTeamIds.includes(teamId));
  const options = activeDepartments.map((d) => ({ value: d.id, label: d.name }));
  const teamOptions = activeTeams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }));

  const departmentForm = (d?: (typeof departments)[number]) => (
    <ActionForm action={saveDepartmentAction} submit="Save">
      {d && <input type="hidden" name="id" value={d.id} />}
      <Field label="Name" name="name" defaultValue={d?.name} required maxLength={100} />
    </ActionForm>
  );
  const teamForm = (t?: (typeof teams)[number], departmentId = "") => (
    <ActionForm action={saveTeamAction} submit="Save">
      {t && <input type="hidden" name="id" value={t.id} />}
      <Field label="Name" name="name" defaultValue={t?.name} required maxLength={100} placeholder="For example: Interns, batch 1" />
      <SelectField label="Department" name="departmentId" defaultValue={t?.departmentId ?? departmentId} options={options} placeholder="Choose a department" required />
    </ActionForm>
  );
  const teamCard = (t: (typeof teams)[number], showManager: boolean) => {
    const members = membersOf(t.id);
    const leads = managersOf(t.id);
    return (
      <article key={t.id} aria-label={t.name} className="flex flex-col gap-4 rounded-lg border p-4">
        <div>
          <h3 className="font-medium break-words">{t.name}</h3>
          <p className="text-xs text-muted-foreground">{members.length === 1 ? "1 member" : `${members.length} members`}, {members.filter((m) => m.status === "working" || m.status === "on_break").length} at work</p>
        </div>
        {showManager && (
          <div className="grid gap-1.5 border-b pb-4">
            <p className="text-xs text-muted-foreground">{leads.length > 1 ? "Managers" : "Manager"}</p>
            {leads.length === 0 ? <span><Tag tone="warn">No manager</Tag></span> : leads.map((m) => <Person key={m.profile.userId} name={m.profile.name} href={`/admin/users/${m.profile.userId}`} />)}
          </div>
        )}
        <div className="flex-1"><Members people={members} /></div>
        <div className="flex flex-wrap gap-2">
          <FormDialog trigger="Add member" title={`Add a member to ${t.name}`}><UserForm teams={teamOptions} teamId={t.id} today={today} /></FormDialog>
          <FormDialog trigger="Edit" title="Edit team" variant="ghost">{teamForm(t)}</FormDialog>
          <Archive kind="team" id={t.id} archived={false} />
        </div>
      </article>
    );
  };
  const grid = "grid gap-4 md:grid-cols-2 xl:grid-cols-3";
  const archived = [...departments.filter((d) => d.archivedAt).map((d) => ({ kind: "department" as const, id: d.id, name: d.name, detail: "Department" })), ...teams.filter((t) => t.archivedAt).map((t) => ({ kind: "team" as const, id: t.id, name: t.name, detail: `Team in ${t.department}` }))];
  const unmanaged = activeTeams.filter((t) => managersOf(t.id).length === 0);
  return (
    <>
      <PageTitle title="Departments and teams" description="Who works where, and who manages whom.">
        <FormDialog trigger="New department" title="New department" size="default">{departmentForm()}</FormDialog>
        {options.length > 0 && <FormDialog trigger="New team" title="New team" variant="default" size="default">{teamForm()}</FormDialog>}
      </PageTitle>
      <StatGrid>
        <Stat icon={Building2} label="Departments" value={activeDepartments.length} />
        <Stat icon={UsersRound} label="Teams" value={activeTeams.length} tone="blue" />
        <Stat icon={UserCog} label="Managers" value={managers.length} tone="amber" />
        <Stat icon={Users} label="Employees" value={board.filter((p) => p.role === "employee").length} tone="green" />
      </StatGrid>
      <Tabs label="View" items={[{ href: "?", label: "By department", active: !byManager }, { href: "?view=managers", label: "By manager", active: byManager }]} />
      {!byManager && (
        <>
          {activeDepartments.length === 0 && <Empty>Create your first department, then add teams to it.</Empty>}
          {activeDepartments.map((d) => {
            const own = activeTeams.filter((t) => t.departmentId === d.id);
            const people = own.reduce((n, t) => n + membersOf(t.id).length, 0);
            return (
              <Section key={d.id} title={d.name} description={`${own.length} team(s), ${people} employee(s)`} action={
                <span className="flex flex-wrap gap-2">
                  <FormDialog trigger="Add team" title={`Add a team to ${d.name}`}>{teamForm(undefined, d.id)}</FormDialog>
                  <FormDialog trigger="Edit" title="Edit department" variant="ghost">{departmentForm(d)}</FormDialog><Archive kind="department" id={d.id} archived={false} />
                </span>}>
                {own.length === 0 ? <Empty>This department has no teams yet.</Empty> : <div className={grid}>{own.map((t) => teamCard(t, true))}</div>}
              </Section>
            );
          })}
        </>
      )}
      {byManager && (
        <>
          {managers.length === 0 && <Empty>There are no managers yet. Add one under Users and choose their teams.</Empty>}
          {managers.map((m) => {
            const own = activeTeams.filter((t) => m.managedTeamIds.includes(t.id));
            const people = own.reduce((n, t) => n + membersOf(t.id).length, 0);
            return (
              <Section key={m.profile.userId} title={m.profile.name} description={`${[...new Set(own.map((t) => t.department))].join(", ") || "No department"}. ${own.length} team(s), ${people} employee(s)`}
                action={<FormDialog trigger="Change teams" title={`Edit ${m.profile.name}`}><UserForm user={{ ...m.profile, id: m.profile.userId, managedTeamIds: m.managedTeamIds }} teams={teamOptions} today={today} /></FormDialog>}>
                {own.length === 0 ? <Empty>This manager has no team yet.</Empty> : <div className={grid}>{own.map((t) => teamCard(t, false))}</div>}
              </Section>
            );
          })}
          {unmanaged.length > 0 && <Section title="Teams without a manager" description="An admin decides on their leave and corrections."><div className={grid}>{unmanaged.map((t) => teamCard(t, false))}</div></Section>}
        </>
      )}
      {archived.length > 0 && (
        <Section title="Archived">
          <ul className="divide-y">{archived.map((a) => <li key={a.id} className="flex items-center justify-between gap-3 py-2.5"><span>{a.name}<span className="block text-xs text-muted-foreground">{a.detail}</span></span><Archive kind={a.kind} id={a.id} archived /></li>)}</ul>
        </Section>
      )}
    </>
  );
}
