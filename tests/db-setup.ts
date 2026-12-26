import { execFileSync } from "node:child_process";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const compose = (...args: string[]) =>
  execFileSync("docker", ["compose", "-f", "compose.test.yaml", ...args], { stdio: "pipe" });

/** Starts an empty database for every run and applies the real migrations. */
export default async function setup() {
  compose("down", "-v", "--timeout", "1");
  compose("up", "-d", "--wait");
  const client = new Client({ connectionString: "postgres://app_migrator:test@127.0.0.1:5434/app" });
  await client.connect();
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  await client.end();
  return () => {
    compose("down", "-v", "--timeout", "1");
  };
}
