"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { date, driveLink, id, optionalId, optionalText, text } from "@/lib/validation";
import * as service from "./service";

const taskFields = z.object({
  teamId: id,
  assigneeId: optionalId,
  title: text("Title", 200),
  description: optionalText(5000),
  type: z.enum(["general", "video_edit"]),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  dueDate: date.optional(),
});

export const createTaskAction = userAction(["admin", "manager"], taskFields, async ({ user, tx }, input) => {
  await service.createTask(tx, user.id, input);
  return "Task created.";
});

export const updateTaskAction = userAction(["admin", "manager"], taskFields.extend({ id }), async ({ tx }, { id, ...input }) => {
  await service.updateTask(tx, id, input);
  return "Task saved.";
});

export const archiveTaskAction = userAction(["admin", "manager"], z.object({ id }), async ({ tx }, input) => {
  await service.archiveTask(tx, input.id);
  return "Task archived.";
});

const everyone = ["admin", "manager", "employee"] as const;

export const setTaskStatusAction = userAction(
  [...everyone],
  z.object({ id, status: z.enum(["todo", "in_progress", "completed"]) }),
  async ({ tx }, input) => {
    await service.setTaskStatus(tx, input.id, input.status);
    return "Status updated.";
  },
);

export const addCommentAction = userAction([...everyone], z.object({ taskId: id, body: text("Comment", 5000) }), async ({ user, tx }, input) => {
  await service.addComment(tx, input.taskId, user.id, input.body);
  return "Comment added.";
});

export const addLinkAction = userAction(
  [...everyone],
  z.object({ taskId: id, url: driveLink, label: optionalText(100) }),
  async ({ user, tx }, input) => {
    await service.addLink(tx, input.taskId, user.id, input.url, input.label);
    return user.role === "employee" ? "Link added. Check that your manager can open the file in Drive." : "Link added.";
  },
);

export const removeLinkAction = userAction([...everyone], z.object({ id }), async ({ tx }, input) => {
  await service.removeLink(tx, input.id);
  return "Link removed.";
});
