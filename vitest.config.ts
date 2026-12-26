import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        resolve: { alias },
        test: {
          name: "db",
          include: ["tests/rls/**/*.test.ts", "tests/integration/**/*.test.ts"],
          globalSetup: "./tests/db-setup.ts",
          testTimeout: 15_000,
          env: {
            DATABASE_URL: "postgres://app_user:test@127.0.0.1:5434/app",
            AUTH_DATABASE_URL: "postgres://app_auth:test@127.0.0.1:5434/app",
            BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret",
            BETTER_AUTH_URL: "http://localhost:3000",
          },
        },
      },
    ],
  },
});
