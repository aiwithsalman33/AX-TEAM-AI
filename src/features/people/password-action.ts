"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { authDatabase } from "@/db/auth-client";
import { profiles } from "@/db/schema";
import { type ActionState, formToObject } from "@/lib/action";
import { auth, MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { currentUser } from "@/lib/session";

const schema = z
  .object({
    current: z.string({ error: "Enter your current password." }),
    next: z.string({ error: "Enter a new password." }).min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`).max(128, "This password is too long."),
    confirm: z.string({ error: "Repeat the new password." }),
  })
  .refine((v) => v.next === v.confirm, "The new passwords do not match.")
  .refine((v) => v.next !== v.current, "Choose a password you have not used before.");

/** Also ends every other session of the user. */
export async function changePasswordAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, message: "Your session has ended. Sign in again." };
    const input = schema.parse(formToObject(form));
    try {
      await auth().api.changePassword({
        body: { currentPassword: input.current, newPassword: input.next, revokeOtherSessions: true },
        headers: await headers(),
      });
    } catch (error) {
      if (error instanceof Error && "statusCode" in error && Number(error.statusCode) < 500) {
        return { ok: false, message: "The current password is not correct." };
      }
      throw error;
    }
    await authDatabase().update(profiles).set({ mustChangePassword: false }).where(eq(profiles.userId, user.id));
    return { ok: true, message: "Password changed." };
  } catch (error) {
    const message = userMessage(error);
    if (!message) console.error("Changing the password failed", error);
    return { ok: false, message: message ?? "Something went wrong. Please try again." };
  }
}
