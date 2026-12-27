"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { checkbox, date, driveLink, id, optionalId, optionalText, text } from "@/lib/validation";
import * as service from "./service";
import { STATUS_LABEL } from "./workflow";

const taskFields = z.object({
  teamId: id,
  projectId: optionalId,
  assigneeId: optionalId,
  title: text("Title", 200),
  description: optionalText(5000),
  type: z.enum(["general", "story", "bug", "video_edit"]),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  dueDate: date.optional(),
});

/** One stage per line. */
const stageLines = z.string().max(5000, "This text is too long.").transform((v) => v.split("\n").map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.string().max(200, "Keep each stage under 200 characters.")).max(50, "Add at most 50 stages."));

export const createTaskAction = userAction(["admin", "manager"], taskFields.extend({ stages: stageLines.optional(), status: z.enum(["backlog", "todo"]).optional() }), async ({ user, tx }, input) => {
  await service.createTask(tx, user.id, input);
  return input.status === "backlog" ? "Task added to the backlog." : "Task created.";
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
  z.object({ id, status: z.enum(["backlog", "todo", "in_progress", "in_review", "completed"], "Choose a status.") }),
  async ({ tx }, input) => {
    await service.setTaskStatus(tx, input.id, input.status);
    return `Moved to ${STATUS_LABEL[input.status]}.`;
  },
);

/** For video edits: saves the link and moves the task together, so neither happens without the other. */
export const sendVideoForReviewAction = userAction([...everyone], z.object({ id, url: driveLink.optional() }), async ({ user, tx }, input) => {
  if (input.url) await service.addLink(tx, input.id, user.id, input.url, "Video for review");
  await service.setTaskStatus(tx, input.id, "in_review");
  return "Sent for review.";
});

export const requestChangesAction = userAction(["admin", "manager"], z.object({ id, note: text("What to change", 2000) }), async ({ user, tx }, input) => {
  await service.requestChanges(tx, input.id, user.id, input.note);
  return "Sent back with your comment.";
});

export const startTaskAction = userAction(["employee", "manager"], z.object({ id }), async ({ tx }, input) => {
  await service.startTask(tx, input.id);
  return "The time on this task is running.";
});

export const pauseTaskAction = userAction(["employee", "manager"], z.object({}), async ({ tx }) => {
  await service.pauseTask(tx);
  return "Task paused.";
});

export const addStagesAction = userAction([...everyone], z.object({ taskId: id, stages: stageLines }), async ({ user, tx }, input) => {
  if (input.stages.length === 0) throw new UserError("Write at least one stage.");
  await service.addStages(tx, input.taskId, user.id, input.stages);
  return input.stages.length === 1 ? "Stage added." : "Stages added.";
});

export const setStageAction = userAction([...everyone], z.object({ id, done: checkbox }), async ({ tx }, input) => {
  await service.setStageDone(tx, input.id, input.done);
  return input.done ? "Stage finished." : "Stage reopened.";
});

export const removeStageAction = userAction([...everyone], z.object({ id }), async ({ tx }, input) => {
  await service.removeStage(tx, input.id);
  return "Stage removed.";
});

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
