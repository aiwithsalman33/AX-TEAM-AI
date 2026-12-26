import { eq, sql } from "drizzle-orm";
import { authDatabase } from "@/db/auth-client";
import { rateLimit } from "@/db/schema";

const WINDOW_MS = 15 * 60 * 1000;

/** Whether the limit was reached in the last 15 minutes. */
export async function limitReached(key: string, limit: number): Promise<boolean> {
  const [row] = await authDatabase().select().from(rateLimit).where(eq(rateLimit.key, key));
  return !!row && row.count >= limit && Date.now() - row.lastRequest < WINDOW_MS;
}

/** Counts one attempt and returns the new total. */
export async function countAttempt(key: string): Promise<number> {
  const now = Date.now();
  const [row] = await authDatabase()
    .insert(rateLimit)
    .values({ key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${rateLimit.lastRequest} < ${now - WINDOW_MS} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: now,
      },
    })
    .returning({ count: rateLimit.count });
  return row!.count;
}

export const clearAttempts = (key: string) => authDatabase().delete(rateLimit).where(eq(rateLimit.key, key));
