import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { leaveRequests, leaveTypes, profiles } from "@/db/schema";
import { env } from "@/lib/env";
import { mailEnabled, sendMail } from "@/lib/mail";
import { formatDate } from "@/lib/time";

const PART = { full: "", first_half: ", first half", second_half: ", second half" };

async function details(tx: Tx, id: string) {
  const [row] = await tx
    .select({ request: leaveRequests, type: leaveTypes.name, name: profiles.name, email: profiles.email, role: profiles.role })
    .from(leaveRequests).innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId)).innerJoin(profiles, eq(profiles.userId, leaveRequests.userId))
    .where(eq(leaveRequests.id, id));
  if (!row) return null;
  const { startDate, endDate, dayPart, reason } = row.request;
  const dates = (startDate === endDate ? formatDate(startDate) : `${formatDate(startDate)} to ${formatDate(endDate)}`) + PART[dayPart];
  return { ...row, dates, lines: [`Leave type: ${row.type}`, `Dates: ${dates}`, `Reason: ${reason}`] };
}

/** Sends after the answer to the user, who should not wait for the mail server. */
const send = (to: string, subject: string, paragraphs: string[]) =>
  void sendMail(to, subject, paragraphs.join("\n\n")).catch((error) => console.error("The leave email could not be sent", error));

const page = (path: string) => `${new URL(env().BETTER_AUTH_URL).origin}${path}`;

/**
 * Prepares the email to the people who decide on this request: the managers of
 * the team, or the admins. Returns a function to call once the change is saved.
 * It says who was told, for the message to the user.
 */
export async function tellApprovers(tx: Tx, requestId: string, kind: "request" | "cancellation"): Promise<() => string> {
  if (!mailEnabled()) return () => "";
  const d = await details(tx, requestId);
  const { rows: approvers } = await tx.execute<{ name: string; email: string }>(sql`select * from app.leave_approvers(${requestId}::uuid)`);
  if (!d || approvers.length === 0) return () => "";
  return () => {
    for (const a of approvers) {
      send(a.email, kind === "request" ? `Leave request from ${d.name}` : `${d.name} asks to cancel leave`, [
        `Hello ${a.name},`,
        kind === "request" ? `${d.name} has applied for leave and waits for your decision.` : `${d.name} asks to cancel leave that is already approved. It stays approved until you decide.`,
        d.lines.join("\n"),
        `Approve or reject it here: ${page("/leave")}`,
      ]);
    }
    return ` An email was sent to ${approvers.map((a) => a.name).join(", ")}.`;
  };
}

/** Prepares the email to the person whose leave was decided. */
export async function tellRequester(tx: Tx, requestId: string, decision: string, deciderName: string): Promise<() => void> {
  if (!mailEnabled()) return () => {};
  const d = await details(tx, requestId);
  if (!d) return () => {};
  return () => send(d.email, `Your leave: ${decision}`, [
    `Hello ${d.name},`, `${deciderName} has decided on your leave: ${decision}.`,
    [...d.lines, ...(d.request.decisionNote ? [`Reply: ${d.request.decisionNote}`] : [])].join("\n"),
    `See your leave here: ${page("/leave")}`,
  ]);
}
