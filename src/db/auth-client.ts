import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { authDb?: NodePgDatabase<typeof schema> };

/** Connects as app_auth. For src/lib/auth.ts and signing in only. */
export function authDatabase() {
  if (!globalForDb.authDb) {
    const pool = new Pool({ connectionString: env().AUTH_DATABASE_URL, max: 5, connectionTimeoutMillis: 5_000 });
    pool.on("error", (error) => console.error("Idle database connection lost", error.message));
    globalForDb.authDb = drizzle(pool, { schema, casing: "snake_case" });
  }
  return globalForDb.authDb;
}
