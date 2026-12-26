"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { checkbox, date, id, optionalId, optionalText, text } from "@/lib/validation";
import * as people from "./service";

const userFields = z.object({
  name: text("Name", 100),
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  role: z.enum(["admin", "manager", "employee"], "Choose a role."),
  teamId: optionalId,
  managedTeamIds: z.array(id).default([]),
  phone: optionalText(30),
  joiningDate: date,
});

export const createUserAction = userAction(["admin"], userFields, async ({ tx }, input) => {
  const { password } = await people.createUser(tx, input);
  return `${input.name} was created. Temporary password: ${password}`;
});

export const updateUserAction = userAction(["admin"], userFields.extend({ id }), async ({ tx }, { id, ...input }) => {
  await people.updateUser(tx, id, input);
  return "User saved.";
});

export const resetPasswordAction = userAction(["admin"], z.object({ id }), async ({ tx }, input) => {
  return `Temporary password: ${await people.resetPassword(tx, input.id)}`;
});

export const setActiveAction = userAction(["admin"], z.object({ id, active: checkbox }), async ({ tx }, input) => {
  await people.setActive(tx, input.id, input.active);
  return input.active ? "User reactivated." : "User deactivated and signed out.";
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

export const updateProfileAction = userAction(
  ["admin", "manager", "employee"],
  z.object({ name: text("Name", 100), phone: optionalText(30) }),
  async ({ user, tx }, input) => {
    await people.updateOwnProfile(tx, user.id, input);
    return "Profile saved.";
  },
);
