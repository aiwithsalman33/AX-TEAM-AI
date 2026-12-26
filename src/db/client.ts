import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import { env } from "@/lib/env";
import * as schema from "./schema";

type Database = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Kept on globalThis so hot reload in development does not open new pools.
const globalForDb = globalThis as unknown as { appDb?: Database };

// Not exported: business data is only reachable through withUser().
function database(): Database {
  if (!globalForDb.appDb) {
    const pool = new Pool({ connectionString: env().DATABASE_URL, max: 10, connectionTimeoutMillis: 5_000 });
    // Without a listener, a database restart would crash the app.
    pool.on("error", (error) => console.error("Idle database connection lost", error.message));
    globalForDb.appDb = drizzle(pool, { schema, casing: "snake_case" });
  }
  return globalForDb.appDb;
}

/**
 * Runs queries as a verified user. The user ID is set for this transaction
 * only, so it cannot leak to another request through a pooled connection.
 * Pass an ID taken from the server-side session, never from request input.
 */
export async function withUser<T>(userId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
  const id = z.uuid().parse(userId);
  return database().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${id}, true)`);
    return run(tx);
  });
}

export async function pingDatabase(): Promise<void> {
  await database().execute(sql`select 1`);
}

/** Flags forgotten check-outs and opens leave accounts. Needs no user and returns no data. */
export async function runMaintenance(): Promise<void> {
  await database().execute(sql`select app.run_maintenance()`);
}
