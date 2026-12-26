"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { checkbox, date, id, optionalText, text } from "@/lib/validation";
import * as service from "./service";

const fields = z.object({ name: text("Name", 200), description: optionalText(5000), startDate: date, dueDate: date });

export const createProjectAction = userAction(["admin", "manager"], fields.extend({ teamId: id }), async ({ user, tx }, input) => {
  await service.createProject(tx, user.id, input);
  return "Project created. Open it to add modules.";
});

export const updateProjectAction = userAction(["admin", "manager"], fields.extend({ id }), async ({ tx }, { id, ...input }) => {
  await service.updateProject(tx, id, input);
  return "Project saved.";
});

export const archiveProjectAction = userAction(["admin", "manager"], z.object({ id, archived: checkbox }), async ({ tx }, input) => {
  await service.setProjectArchived(tx, input.id, input.archived);
  return input.archived ? "Project archived." : "Project restored.";
});
