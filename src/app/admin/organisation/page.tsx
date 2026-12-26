import type { Metadata } from "next";
import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { Field, SelectField } from "@/components/fields";
import { DataTable, PageTitle, Section, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { saveDepartmentAction, saveTeamAction, setArchivedAction } from "@/features/people/actions";
import { listDepartments, listTeams, listUsers } from "@/features/people/service";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Departments and teams" };

function Archive({ kind, id, archived }: { kind: "department" | "team"; id: string; archived: boolean }) {
  return archived
    ? <ActionButton action={setArchivedAction} values={{ kind, id }} variant="outline" size="sm">Restore</ActionButton>
    : <ActionButton action={setArchivedAction} values={{ kind, id, archived: "on" }} variant="outline" size="sm" confirm={`Archive this ${kind}?`}>Archive</ActionButton>;
}

export default async function OrganisationPage() {
  const user = await requireUser("admin");
  const { departments, teams, users } = await withUser(user.id, async (tx) => ({ departments: await listDepartments(tx, true), teams: await listTeams(tx, true), users: await listUsers(tx) }));
  const options = departments.filter((d) => !d.archivedAt).map((d) => ({ value: d.id, label: d.name }));
  const departmentForm = (d?: (typeof departments)[number]) => (
    <ActionForm action={saveDepartmentAction} submit="Save">
      {d && <input type="hidden" name="id" value={d.id} />}
      <Field label="Name" name="name" defaultValue={d?.name} required maxLength={100} />
    </ActionForm>
  );
  const teamForm = (t?: (typeof teams)[number]) => (
    <ActionForm action={saveTeamAction} submit="Save">
      {t && <input type="hidden" name="id" value={t.id} />}
      <Field label="Name" name="name" defaultValue={t?.name} required maxLength={100} />
      <SelectField label="Department" name="departmentId" defaultValue={t?.departmentId ?? ""} options={options} placeholder="Choose a department" required />
    </ActionForm>
  );
  return (
    <>
      <PageTitle title="Departments and teams" />
      <Section title="Departments" action={<FormDialog trigger="New department" title="New department" variant="default">{departmentForm()}</FormDialog>}>
        <DataTable
          head={["Name", "Teams", "Status", ""]} empty="Create your first department."
          rows={departments.map((d) => ({
            key: d.id,
            cells: [d.name, teams.filter((t) => t.departmentId === d.id && !t.archivedAt).length, d.archivedAt ? <Tag key="s">Archived</Tag> : <Tag key="s" tone="good">Active</Tag>,
              <span key="a" className="flex gap-2"><FormDialog trigger="Edit" title="Edit department">{departmentForm(d)}</FormDialog><Archive kind="department" id={d.id} archived={!!d.archivedAt} /></span>],
          }))}
        />
      </Section>
      <Section title="Teams" action={options.length > 0 && <FormDialog trigger="New team" title="New team" variant="default">{teamForm()}</FormDialog>}>
        <DataTable
          head={["Name", "Department", "Managers", "Members", "Status", ""]} empty="Create a department first, then add teams to it."
          rows={teams.map((t) => ({
            key: t.id,
            cells: [t.name, t.department, users.filter((u) => u.managedTeamIds.includes(t.id) && !u.profile.deactivatedAt).map((u) => u.profile.name).join(", ") || <Tag key="m" tone="warn">None</Tag>, t.members,
              t.archivedAt ? <Tag key="s">Archived</Tag> : <Tag key="s" tone="good">Active</Tag>,
              <span key="a" className="flex gap-2"><FormDialog trigger="Edit" title="Edit team">{teamForm(t)}</FormDialog><Archive kind="team" id={t.id} archived={!!t.archivedAt} /></span>],
          }))}
        />
      </Section>
    </>
  );
}
