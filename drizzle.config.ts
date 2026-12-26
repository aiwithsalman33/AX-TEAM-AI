import { defineConfig } from "drizzle-kit";

// Used only to generate SQL. Migrations are applied by scripts/migrate.ts.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  casing: "snake_case",
  schemaFilter: ["public", "auth"],
});
