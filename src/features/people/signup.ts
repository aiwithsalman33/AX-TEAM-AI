import { hashPassword } from "better-auth/crypto";
import { count, eq } from "drizzle-orm";
import { authDatabase } from "@/db/auth-client";
import { signupRequest, user } from "@/db/schema";
import { countAttempt } from "@/lib/attempts";
import { UserError } from "@/lib/errors";

// Generous, because a whole office can share one address.
const MAX_PER_ADDRESS = 20;
const MAX_WAITING = 200;

export type SignupInput = { name: string; email: string; phone?: string; password: string };

/**
 * Stores a request for an account. It never tells whether the address already
 * has an account or a request, and never changes an existing request, so nobody
 * can replace the password that another person chose.
 */
export async function requestSignup(input: SignupInput, ipAddress: string) {
  if ((await countAttempt(`sign-up:${ipAddress}`)) > MAX_PER_ADDRESS) throw new UserError("Too many requests. Try again in 15 minutes.");
  const db = authDatabase();
  const password = await hashPassword(input.password); // before the checks, so every answer takes equally long
  const [waiting] = await db.select({ n: count(signupRequest.id) }).from(signupRequest);
  if (waiting!.n >= MAX_WAITING) throw new UserError("Sign-up is not possible right now. Please contact your admin.");
  const email = input.email.toLowerCase();
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  if (!existing) await db.insert(signupRequest).values({ name: input.name, email, phone: input.phone ?? null, password }).onConflictDoNothing();
}
