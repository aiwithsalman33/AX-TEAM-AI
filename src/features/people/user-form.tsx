"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { CheckField, Field, SelectField } from "@/components/fields";
import type { Role } from "@/lib/session";
import { createUserAction, updateUserAction } from "./actions";

type Values = { id: string; name: string; email: string; role: Role; teamId: string | null; phone: string | null; joiningDate: string; managedTeamIds: string[] };

export function UserForm({ user, teams, today }: { user?: Values; teams: { value: string; label: string }[]; today: string }) {
  const [role, setRole] = useState<Role>(user?.role ?? "employee");
  return (
    <ActionForm action={user ? updateUserAction : createUserAction} submit={user ? "Save" : "Create user"}>
      {user && <input type="hidden" name="id" value={user.id} />}
      <Field label="Name" name="name" defaultValue={user?.name} required maxLength={100} />
      <Field label="Email" name="email" type="email" defaultValue={user?.email} required />
      <Field label="Phone (optional)" name="phone" type="tel" defaultValue={user?.phone ?? ""} maxLength={30} />
      <Field label="Joining date" name="joiningDate" type="date" defaultValue={user?.joiningDate ?? today} required />
      <SelectField label="Role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} options={[{ value: "employee", label: "Employee" }, { value: "manager", label: "Manager" }, { value: "admin", label: "Admin" }]} />
      {role === "employee" && <SelectField label="Team" name="teamId" defaultValue={user?.teamId ?? ""} options={teams} placeholder="Choose a team" required />}
      {role === "manager" && (
        <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium">Teams they manage</legend>
          {teams.length === 0 && <p className="text-sm text-muted-foreground">There are no teams yet.</p>}
          {teams.map((t) => <CheckField key={t.value} label={t.label} name="managedTeamIds[]" value={t.value} defaultChecked={user?.managedTeamIds.includes(t.value)} />)}
        </fieldset>
      )}
      {!user && <p className="text-sm text-muted-foreground">You get a temporary password to pass on. It must be changed at the first sign-in.</p>}
    </ActionForm>
  );
}
