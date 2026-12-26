import { execFileSync, spawn } from "node:child_process";
import { compose, SMTP_PORT, url } from "./database";

compose("down", "-v", "--timeout", "1");
compose("up", "-d", "--wait");
const env = {
  ...process.env,
  NODE_ENV: "production" as const,
  MIGRATION_DATABASE_URL: url("app_migrator"), DATABASE_URL: url("app_user"), AUTH_DATABASE_URL: url("app_auth"),
  BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e", BETTER_AUTH_URL: "http://localhost:3100",
  ADMIN_NAME: "Asha Admin", ADMIN_EMAIL: "admin@example.test", ADMIN_PASSWORD: "first-password",
  SMTP_HOST: "127.0.0.1", SMTP_PORT: String(SMTP_PORT), SMTP_FROM: "Team <no-reply@example.test>",
};
execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/migrate.ts"], { env, stdio: "inherit" });
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3100"], { env, stdio: "inherit" });
server.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill());
