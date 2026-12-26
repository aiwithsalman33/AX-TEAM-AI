import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { type Tx, withUser } from "@/db/client";
import { userMessage } from "./errors";
import { currentUser, type CurrentUser, type Role } from "./session";

export type ActionState = { ok: boolean; message: string } | null;
export type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

/** Fields named "x[]" become arrays; empty fields are left out. */
export function formToObject(form: FormData): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    if (key.startsWith("$")) continue;
    if (key.endsWith("[]")) result[key.slice(0, -2)] = form.getAll(key);
    else if (form.get(key) !== "") result[key] = form.get(key);
  }
  return result;
}

/**
 * Wraps every change: checks the session and role, validates the input, then
 * runs in a transaction filtered by row-level security. `run` returns the
 * message shown to the user, or a function that returns it and runs after the
 * change is saved, for example to send an email about it.
 */
export function userAction<S extends z.ZodType>(
  roles: Role[],
  schema: S,
  run: (ctx: { user: CurrentUser; tx: Tx }, input: z.output<S>) => Promise<string | (() => Promise<string>)>,
): Action {
  return async (_previous, form) => {
    try {
      const user = await currentUser();
      if (!user) return { ok: false, message: "Your session has ended. Sign in again." };
      if (user.mustChangePassword || !roles.includes(user.role)) {
        return { ok: false, message: "You do not have access to this." };
      }
      const input = schema.parse(formToObject(form));
      const result = await withUser(user.id, (tx) => run({ user, tx }, input));
      const message = typeof result === "string" ? result : await result();
      revalidatePath("/", "layout");
      return { ok: true, message };
    } catch (error) {
      const message = userMessage(error);
      if (!message) console.error("Action failed", error);
      return { ok: false, message: message ?? "Something went wrong. Please try again." };
    }
  };
}
