import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("MIGRATION_DATABASE_URL is not set");

const client = new Client({ connectionString });
await client.connect();
try {
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  console.log("Migrations are up to date");
} finally {
  await client.end();
}
