"use server";

import { z } from "zod";
import { withUser } from "@/db/client";
import { userAction } from "@/lib/action";
import { UserError, userMessage } from "@/lib/errors";
import { currentUser } from "@/lib/session";
import { date, driveLink, id, optionalText, text } from "@/lib/validation";
import { tellApprovers, tellRequester } from "./leave-mail";
import * as leave from "./service";

const dayPart = z.enum(["full", "first_half", "second_half"], "Choose full or half day.");

export const applyForLeaveAction = userAction(
  ["employee", "manager"],
  z.object({ leaveTypeId: id, startDate: date, endDate: date, dayPart, reason: text("The reason", 500), certificateUrl: driveLink.optional() }),
  async ({ user, tx }, input) => {
    const tell = await tellApprovers(tx, await leave.applyForLeave(tx, user.id, input), "request");
    return async () => `Leave request sent.${tell()}`;
  },
);

const previewSchema = z.object({ leaveTypeId: id, startDate: date, endDate: date, dayPart });
export type LeavePreview = { days: number; available: number | null; needsCertificate: boolean } | { error: string } | null;

export async function previewLeaveAction(input: unknown): Promise<LeavePreview> {
  const parsed = previewSchema.safeParse(input);
  const user = await currentUser();
  if (!parsed.success || !user || user.mustChangePassword || user.role === "admin") return null;
  try {
    return await withUser(user.id, (tx) => leave.previewLeave(tx, user.id, parsed.data));
  } catch (error) {
    return { error: userMessage(error) ?? "The balance could not be loaded." };
  }
}

export const cancelLeaveAction = userAction(["employee", "manager"], z.object({ id }), async ({ user, tx }, input) => {
  const result = await leave.cancelLeave(tx, user.id, input.id);
  if (result === "cancelled") return "Request cancelled.";
  const tell = await tellApprovers(tx, input.id, "cancellation");
  return async () => `Cancellation sent for approval.${tell()}`;
});

export const decideLeaveAction = userAction(
  ["admin", "manager"],
  z.object({ id, decision: z.enum(["approved", "rejected"]), note: optionalText(500) }),
  async ({ user, tx }, input) => {
    if (input.decision === "rejected" && !input.note) throw new UserError("Give a reason for the rejection.");
    await leave.decideLeave(tx, input.id, input.decision, input.note);
    const tell = await tellRequester(tx, input.id, input.decision, user.name);
    return async () => {
      tell();
      return input.decision === "approved" ? "Leave approved." : "Leave rejected.";
    };
  },
);

export const decideCancellationAction = userAction(
  ["admin", "manager"],
  z.object({ id, decision: z.enum(["accept", "decline"]) }),
  async ({ user, tx }, input) => {
    await leave.decideCancellation(tx, input.id, input.decision === "accept");
    const tell = await tellRequester(tx, input.id, input.decision === "accept" ? "cancelled, as you asked" : "not cancelled, it stays approved", user.name);
    return async () => {
      tell();
      return input.decision === "accept" ? "Leave cancelled and balance restored." : "Cancellation declined.";
    };
  },
);

export const overrideLeaveAction = userAction(
  ["admin"],
  z.object({ id, status: z.enum(["approved", "rejected", "cancelled"]), reason: text("The reason", 500) }),
  async ({ user, tx }, input) => {
    await leave.overrideLeave(tx, input.id, input.status, input.reason);
    const tell = await tellRequester(tx, input.id, input.status, user.name);
    return async () => {
      tell();
      return "Decision overridden.";
    };
  },
);

export const adjustBalanceAction = userAction(
  ["admin"],
  z.object({
    userId: id, leaveTypeId: id, year: z.coerce.number().int().min(2000).max(2100),
    amount: z.coerce.number({ error: "Enter the number of days." }).min(-366).max(366).multipleOf(0.5, "Use whole or half days.").refine((n) => n !== 0, "Enter the number of days."),
    note: text("The reason", 500),
  }),
  async ({ tx }, input) => {
    await leave.adjustBalance(tx, input);
    return "Balance adjusted.";
  },
);
