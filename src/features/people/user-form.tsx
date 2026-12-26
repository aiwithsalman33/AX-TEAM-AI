"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { CheckField, Field, SelectField } from "@/components/fields";
import type { Role } from "@/lib/session";
import { approveSignupAction, createUserAction, inviteMemberAction, resetPasswordAction, updateUserAction } from "./actions";

/** Plain text, so the admin can check it. The user replaces it at the next sign-in. */
const PasswordField = () => (
  <Field label="Password (optional)" name="password" autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={10} maxLength={128} hint="At least 10 characters. Leave it empty to get one made for you." />
);

export function SetPasswordForm({ id }: { id: string }) {
  return (
    <ActionForm action={resetPasswordAction} submit="Set password">
      <input type="hidden" name="id" value={id} />
      <PasswordField />
      <p className="text-sm text-muted-foreground">This signs them out. They choose their own password at the next sign-in.</p>
    </ActionForm>
  );
}

/** For a manager, who adds employees to their own teams only. */
export function InviteForm({ teams, today }: { teams: { value: string; label: string }[]; today: string }) {
  return (
    <ActionForm action={inviteMemberAction} submit="Send invite">
      <Field label="Name" name="name" required maxLength={100} />
      <Field label="Email" name="email" type="email" required />
      <Field label="Phone (optional)" name="phone" type="tel" maxLength={30} />
      <SelectField label="Team" name="teamId" options={teams} required />
      <Field label="Joining date" name="joiningDate" type="date" defaultValue={today} required />
      <p className="text-sm text-muted-foreground">They get a welcome email with a temporary password if email is set up. It must be changed at the first sign-in.</p>
    </ActionForm>
  );
}

type Request = { id: string; name: string; email: string; phone: string | null };
type Values = { id: string; name: string; email: string; role: Role; teamId: string | null; phone: string | null; joiningDate: string; managedTeamIds: string[] };

/** Creates or edits a user, or approves a request for an account. */
export function UserForm({ user, request, teams, teamId, today }: { teamId?: string; user?: Values; request?: Request; teams: { value: string; label: string }[]; today: string }) {
  const [role, setRole] = useState<Role>(user?.role ?? "employee");
  const known = user ?? request;
  return (
    <ActionForm action={request ? approveSignupAction : user ? updateUserAction : createUserAction} submit={request ? "Approve" : user ? "Save" : "Create user"}>
      {known && <input type="hidden" name="id" value={known.id} />}
      <Field label="Name" name="name" defaultValue={known?.name} required maxLength={100} />
      {request
        ? <p className="text-sm">Email: <strong className="font-medium break-all">{request.email}</strong></p>
        : <Field label="Email" name="email" type="email" defaultValue={user?.email} required />}
      <Field label="Phone (optional)" name="phone" type="tel" defaultValue={known?.phone ?? ""} maxLength={30} />
      <Field label="Joining date" name="joiningDate" type="date" defaultValue={user?.joiningDate ?? today} required />
      <SelectField label="Role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} options={[{ value: "employee", label: "Employee" }, { value: "manager", label: "Manager" }, { value: "admin", label: "Admin" }]} />
      {role === "employee" && <SelectField label="Team" name="teamId" defaultValue={user?.teamId ?? teamId ?? ""} options={teams} placeholder="Choose a team" required />}
      {role === "manager" && (
        <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium">Teams they manage</legend>
          {teams.length === 0 && <p className="text-sm text-muted-foreground">There are no teams yet.</p>}
          {teams.map((t) => <CheckField key={t.value} label={t.label} name="managedTeamIds[]" value={t.value} defaultChecked={user?.managedTeamIds.includes(t.value)} />)}
        </fieldset>
      )}
      {request && <p className="text-sm text-muted-foreground">Make sure that this person really sent the request. They sign in with the password they chose.</p>}
      {!known && <PasswordField />}
      {!known && <p className="text-sm text-muted-foreground">They get a welcome email with this password if email is set up. It must be changed at the first sign-in.</p>}
    </ActionForm>
  );
}
