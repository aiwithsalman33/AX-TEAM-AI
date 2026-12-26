import { execFileSync } from "node:child_process";

export const PORT = "5435";
export const SMTP_PORT = 3125;
export const compose = (...args: string[]) =>
  execFileSync("docker", ["compose", "-p", "team-management-e2e", "-f", "compose.test.yaml", ...args], { stdio: "pipe", env: { ...process.env, TEST_DB_PORT: PORT } });
export const url = (role: string) => `postgres://${role}:test@127.0.0.1:${PORT}/app`;
