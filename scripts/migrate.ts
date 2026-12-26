import { hashPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { z } from "zod";

/** Applies migrations, then creates the first admin if there is none. Safe to run again. */

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("MIGRATION_DATABASE_URL is not set");

const adminSchema = z.object({
  ADMIN_NAME: z.string().trim().min(1),
  ADMIN_EMAIL: z.email().trim().toLowerCase(),
  ADMIN_PASSWORD: z.string().min(10, "must have at least 10 characters"),
});

const client = new Client({ connectionString });
await client.connect();
try {
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  console.log("Migrations are up to date");

  const { rowCount } = await client.query("select 1 from profiles where role = 'admin' limit 1");
  if (rowCount) {
    console.log("An admin already exists");
  } else {
    const parsed = adminSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Cannot create the first admin: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    }
    const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = parsed.data;
    await client.query("begin");
    const { rows } = await client.query<{ id: string }>(
      `insert into auth."user" (name, email, email_verified) values ($1, $2, true) returning id`, [ADMIN_NAME, ADMIN_EMAIL]);
    const id = rows[0]!.id;
    await client.query("insert into auth.account (account_id, provider_id, user_id, password) values ($1::text, 'credential', $1::uuid, $2)", [id, await hashPassword(ADMIN_PASSWORD)]);
    await client.query("insert into profiles (user_id, role, name, email, joining_date) values ($1, 'admin', $2, $3, current_date)", [id, ADMIN_NAME, ADMIN_EMAIL]);
    await client.query("commit");
    console.log("Created the first admin. The password must be changed at the first sign-in");
  }
} finally {
  await client.end();
}
