# Team management

Tasks, attendance and leave for a small company. Next.js and PostgreSQL, running in Docker.

Built so far: phase 1 (project setup, schema, migrations, row-level security). The VPS, backup and rollback guide is written in phase 7.

## Run everything in Docker

1. Copy `.env.example` to `.env` and fill in every value. Use `openssl rand -hex 24` for each password.
2. Run `docker compose up -d --build --wait`.
3. Open https://localhost. The browser warns about the certificate because it is locally issued.

Migrations run on their own before the app starts. The database passwords are set only when the database volume is first created; changing them in `.env` later does not change them in the database.

## Develop

Needs Node 24, pnpm and Docker.

1. Create `.env` as above and uncomment the last two lines, replacing the password names with the real passwords.
2. `pnpm install`
3. `docker compose -f compose.dev.yaml up -d --wait` starts a database on port 5433.
4. `pnpm exec tsx --env-file=.env scripts/migrate.ts`
5. `pnpm dev`, then open http://localhost:3000

## Test

`pnpm test` starts a throwaway PostgreSQL container on port 5434, applies the real migrations, runs the tests and removes the container. Also run `pnpm typecheck` and `pnpm lint`.

## Change the database

1. Edit `src/db/schema` and run `pnpm db:generate --name what_changed`.
2. A new table also needs grants and policies in a custom migration: `pnpm exec drizzle-kit generate --custom --name what_changed_security`. Tests fail for any table without forced row-level security and a policy for each command.
3. Never edit a migration that has already been deployed.

## How access control works

- `withUser(userId, ...)` in `src/db/client.ts` is the only way to query business data. It sets the user for one transaction.
- Policies in `drizzle/0001_security.sql` read the role and team from the database.
- Triggers in the same file enforce rules about columns and status changes, and set attendance times from the database clock.

| Database role | Used by |
|---|---|
| `app_migrator` | Migration job. Owns the tables |
| `app_user` | The app. Always filtered by row-level security |
| `app_auth` | Sign-in only |
| `app_definer` | Owns helper functions. Cannot log in |
| `app_backup` | Backups. Read-only |
