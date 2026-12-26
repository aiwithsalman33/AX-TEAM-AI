"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { checkbox, date, id, optionalId, optionalText, text } from "@/lib/validation";
import * as people from "./service";
import { welcome } from "./welcome-mail";

const userFields = z.object({
  name: text("Name", 100),
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  role: z.enum(["admin", "manager", "employee"], "Choose a role."),
  teamId: optionalId,
  managedTeamIds: z.array(id).default([]),
  phone: optionalText(30),
  joiningDate: date,
});

const newPassword = z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`).max(128, "This password is too long.").optional();

export const createUserAction = userAction(["admin"], userFields.extend({ password: newPassword }), async ({ tx }, input) => {
  const { password } = await people.createUser(tx, input);
  const teams = await people.teamNames(tx, input);
  return async () => `${input.name} was created. ${await welcome({ ...input, teams, temporaryPassword: password })} Temporary password: ${password}`;
});

export const inviteMemberAction = userAction(["manager"], userFields.pick({ name: true, email: true, phone: true, joiningDate: true }).extend({ teamId: id }), async ({ tx }, input) => {
  const { password } = await people.inviteMember(tx, input);
  const member = { ...input, role: "employee" as const, managedTeamIds: [] };
  const teams = await people.teamNames(tx, member);
  return async () => `${input.name} was added to your team. ${await welcome({ ...member, teams, temporaryPassword: password })} Temporary password: ${password}`;
});

export const approveSignupAction = userAction(["admin"], userFields.omit({ email: true }).extend({ id }), async ({ tx }, { id, ...input }) => {
  const { email } = await people.approveSignup(tx, id, input);
  const teams = await people.teamNames(tx, input);
  return async () => `${input.name} was approved. ${await welcome({ ...input, email, teams })}`;
});

export const rejectSignupAction = userAction(["admin"], z.object({ id }), async ({ tx }, input) => {
  await people.rejectSignup(tx, input.id);
  return "Request rejected.";
});

export const updateUserAction = userAction(["admin"], userFields.extend({ id }), async ({ tx }, { id, ...input }) => {
  await people.updateUser(tx, id, input);
  return "User saved.";
});

export const resetPasswordAction = userAction(["admin"], z.object({ id, password: newPassword }), async ({ tx }, input) => {
  return `Pass this on. Temporary password: ${await people.resetPassword(tx, input.id, input.password)}`;
});

export const setActiveAction = userAction(["admin"], z.object({ id, active: checkbox }), async ({ tx }, input) => {
  await people.setActive(tx, input.id, input.active);
  return input.active ? "User reactivated." : "User deactivated and signed out.";
});

export const deleteUserAction = userAction(["admin"], z.object({ id }), async ({ tx }, input) => {
  await people.deleteUser(tx, input.id);
  return "User deleted.";
});

export const saveDepartmentAction = userAction(["admin"], z.object({ id: optionalId, name: text("Name", 100) }), async ({ tx }, input) => {
  await people.saveDepartment(tx, input);
  return "Department saved.";
});

export const saveTeamAction = userAction(
  ["admin"],
  z.object({ id: optionalId, name: text("Name", 100), departmentId: id }),
  async ({ tx }, input) => {
    await people.saveTeam(tx, input);
    return "Team saved.";
  },
);

export const setArchivedAction = userAction(
  ["admin"],
  z.object({ kind: z.enum(["department", "team"]), id, archived: checkbox }),
  async ({ tx }, input) => {
    await people.setArchived(tx, input.kind, input.id, input.archived);
    return input.archived ? "Archived." : "Restored.";
  },
);

export const finishTourAction = userAction(["admin", "manager", "employee"], z.object({}), async ({ user, tx }) => {
  await people.finishTour(tx, user.id);
  return "Tour finished.";
});

export const updateProfileAction = userAction(
  ["admin", "manager", "employee"],
  z.object({ name: text("Name", 100), phone: optionalText(30) }),
  async ({ user, tx }, input) => {
    await people.updateOwnProfile(tx, user.id, input);
    return "Profile saved.";
  },
);
