"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { UserError } from "@/lib/errors";
import type { Role } from "@/lib/session";
import { fromLocalDateTime } from "@/lib/time";
import { id, localDateTime, optionalId, optionalText, text } from "@/lib/validation";
import * as attendance from "./service";

const nothing = z.object({});
const WORKERS: Role[] = ["employee", "manager"];

export const checkInAction = userAction(WORKERS, nothing, async ({ user, tx }) => {
  await attendance.checkIn(tx, user.id);
  return `Checked in at ${(await attendance.workState(tx, user.id)).checkedInAt}.`;
});
export const startBreakAction = userAction(WORKERS, nothing, async ({ user, tx }) => {
  await attendance.startBreak(tx, user.id);
  return "Enjoy your break.";
});
export const resumeAction = userAction(WORKERS, nothing, async ({ user, tx }) => {
  await attendance.resumeWork(tx, user.id);
  return "Welcome back.";
});
export const checkOutAction = userAction(WORKERS, nothing, async ({ user, tx }) => {
  await attendance.checkOut(tx, user.id);
  const { time, worked } = await attendance.workState(tx, user.id);
  return `Checked out at ${time}. You worked ${worked} today.`;
});

const timesFields = z.object({
  sessionId: optionalId,
  checkInAt: localDateTime,
  checkOutAt: localDateTime,
  breakStart: z.array(z.union([localDateTime, z.literal("")])).default([]),
  breakEnd: z.array(z.union([localDateTime, z.literal("")])).default([]),
  reason: text("The reason", 500),
});

/** Form times are wall-clock times in the company timezone. */
function toTimes(input: z.output<typeof timesFields>, timezone: string): attendance.CorrectionTimes {
  const at = (value: string) => fromLocalDateTime(value, timezone);
  const breaks: attendance.CorrectionTimes["breaks"] = [];
  input.breakStart.forEach((start, i) => {
    const end = input.breakEnd[i];
    if (!start && !end) return;
    if (!start || !end) throw new UserError("Each break needs a start and an end.");
    breaks.push({ startAt: at(start), endAt: at(end) });
  });
  return { checkInAt: at(input.checkInAt), checkOutAt: at(input.checkOutAt), breaks };
}

export const requestCorrectionAction = userAction(WORKERS, timesFields, async ({ user, tx }, input) => {
  await attendance.requestCorrection(tx, user.id, input.sessionId ?? null, toTimes(input, user.timezone), input.reason);
  return user.role === "manager" ? "Request sent to the admin." : "Request sent to your manager.";
});

export const adminCorrectAction = userAction(["admin"], timesFields.extend({ userId: id }), async ({ user, tx }, input) => {
  await attendance.adminCorrect(tx, input.userId, input.sessionId ?? null, toTimes(input, user.timezone), input.reason);
  return "Attendance corrected.";
});

export const cancelCorrectionAction = userAction(WORKERS, z.object({ id }), async ({ tx }, input) => {
  await attendance.decideCorrection(tx, input.id, "cancelled");
  return "Request cancelled.";
});

export const decideCorrectionAction = userAction(
  ["admin", "manager"],
  z.object({ id, decision: z.enum(["approved", "rejected"]), note: optionalText(500) }),
  async ({ tx }, input) => {
    if (input.decision === "rejected" && !input.note) throw new UserError("Give a reason for the rejection.");
    await attendance.decideCorrection(tx, input.id, input.decision, input.note);
    return input.decision === "approved" ? "Correction applied." : "Request rejected.";
  },
);

