# Ax team

Projects, tasks, attendance and leave for a small company, with departments, teams and three roles: admin, manager and employee. Built with Next.js and PostgreSQL. Everything runs in Docker on one server.

- [Try it on your computer](#try-it-on-your-computer)
- [Install on a VPS](#install-on-a-vps)
- [Install with Dokploy](#install-with-dokploy)
- [Update and roll back](#update-and-roll-back)
- [Back up and restore](#back-up-and-restore)
- [Develop and test](#develop-and-test)
- [How it works](#how-it-works)

## Try it on your computer

Needs Docker with Compose.

1. Copy `.env.example` to `.env`. Fill in the admin, `BETTER_AUTH_SECRET` and every `DB_…_PASSWORD`. Keep `SITE_ADDRESS=localhost`.
2. Run `docker compose up -d --build --wait`.
3. Open https://localhost and sign in. The browser warns about the certificate because it is issued locally.

You must change the admin password at the first sign-in. Then create departments, teams and users in that order, and check **Company settings** for the shift, holidays and leave types.

## Install on a VPS

These steps are for Ubuntu 24.04 with at least 2 GB of memory. The build needs the most memory; on a smaller server, add swap. Running takes much less: the containers may use at most 864 MB together, and used about 310 MB in a test with 50 people. The limits are in the Compose files.

1. **Domain.** Create an A record (and AAAA, if the server has IPv6) that points to the server. The HTTPS certificate is requested on the first start, so do this first.
2. **Docker.** Follow https://docs.docker.com/engine/install/ubuntu/.
3. **Firewall.** Allow only SSH and the web:
   ```sh
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443
   sudo ufw enable
   ```
   Docker bypasses ufw for ports it publishes. That is safe here because only Caddy publishes any (80 and 443). Never add `ports:` to the database.
4. **Code.**
   ```sh
   git clone https://github.com/aiwithsalman33/AX-TEAM-AI.git team-management
   cd team-management
   cp .env.example .env
   chmod 600 .env
   nano .env
   ```
   Set `SITE_ADDRESS` to your domain, without `https://`. Use `openssl rand -hex 24` for each database password and `openssl rand -hex 32` for `BETTER_AUTH_SECRET`. Keep a copy of `.env` in a password manager.
5. **Backups.** Create a private bucket on S3-compatible storage at another provider and fill in the `BACKUP_…` values.
6. **Start.** `docker compose up -d --build --wait`
7. **Check.** Open your domain, sign in and change the password. Then:
   ```sh
   docker compose ps            # everything is healthy; migrate is not listed because it has finished
   docker compose logs backup   # "Copied the backups off the server"
   ```
8. Remove `ADMIN_PASSWORD` from `.env`. It is not used again.

The database passwords are set when the database is first created. Changing them in `.env` later does not change them in the database.

## Install with Dokploy

Dokploy's own proxy has ports 80 and 443 and handles HTTPS. `docker-compose.prod.yml` therefore runs Caddy on port 8080 behind it: visitor → Dokploy → Caddy → app.

1. Point your domain's DNS A record at the Dokploy server.
2. In your project, create a **Compose** service of type Docker Compose. Choose this repository and the branch `main`, and set the compose path to `./docker-compose.prod.yml`.
3. Open **Environment** and paste your variables: the same ones as in `.env.example`, with `SITE_ADDRESS` set to your domain without `https://`. Keep **Create .env file** on.
   For password reset by email, fill in the `SMTP_…` values. After deploying, test them under **Company settings → Email** in the app.
4. Under **Settings → Networking → Domains**, add the same domain: service `team-caddy`, port `8080`, HTTPS on, certificate Let's Encrypt.
5. Deploy, sign in and change the password. Then remove `ADMIN_PASSWORD` from the environment.

The database passwords are fixed at the first deployment. Do not use **Deploy with fresh volumes** or tick **Also delete its volumes**: both delete the database and the local backups.

The service names differ in the commands below: use `team-app`, `team-db`, `team-caddy` and `team-backup`, and run them from the service's folder on the server with `-p <app name> -f docker-compose.prod.yml`.

## Update and roll back

Update:

```sh
docker compose exec backup backup.sh
docker tag team-management-app team-management-app:previous
git rev-parse HEAD > .previous-version
git pull
docker compose up -d --build --wait
```

Migrations run before the new version starts. If one fails, it is undone completely and the new version does not start.

Roll back the code:

```sh
git checkout "$(cat .previous-version)"
docker tag team-management-app:previous team-management-app
docker compose up -d --no-build --wait
```

Migrations are not reversed. If the older version does not work with the newer database, also restore the backup you made before the update. Return to the latest version later with `git checkout main`.

## Back up and restore

The `backup` service makes one backup a day, copies it off the server and keeps 14 days in both places. It is reported as unhealthy when the newest backup or off-site copy is more than 26 hours old. Backups contain personal data and password hashes, so keep the bucket private.

```sh
docker compose exec backup backup.sh          # make one now
docker compose exec backup ls -lh /backups    # list them
```

Restore:

```sh
docker compose stop app
docker compose run --rm --env-from-file .env backup restore.sh app-YYYYMMDDTHHMMSSZ.dump
docker compose up -d --wait
```

The restore loads into a new database and swaps it in only when it has succeeded. The previous data stays in a database named `app_before_…`. When you no longer need it: `docker compose exec db psql -U postgres -c 'drop database app_before_…'`.

To fetch a copy from off the server, for example on a new VPS, install as above and first run:

```sh
docker compose exec backup sh -c 'rclone ls "$BACKUP_REMOTE"'
docker compose exec backup sh -c 'rclone copy "$BACKUP_REMOTE/app-YYYYMMDDTHHMMSSZ.dump" /backups/'
```

Practise a restore a few times a year. A backup that was never restored is only a hope.

## Develop and test

Needs Node 24 (which includes npm) and Docker.

1. Create `.env` as above and uncomment the last four lines, replacing the names with the real passwords.
2. `npm ci`
3. `docker compose -f compose.dev.yaml up -d --wait` starts a database on port 5433.
4. `npm run db:migrate`
5. `npm run dev`, then open http://localhost:3000

| Command | What it does |
|---|---|
| `npm test` | Unit, access-control and integration tests, on a throwaway PostgreSQL container |
| `npm run build` then `npm run test:e2e` | Browser tests of the production build. Once: `npx playwright install chromium` |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run build` then `npm run guide:screenshots` | Takes the pictures in `public/guide` again, with invented people. Run it after a change to the design |

Changing the database:

1. Edit `src/db/schema` and run `npm run db:generate -- --name what_changed`.
2. A new table also needs grants and policies in a custom migration: `npx drizzle-kit generate --custom --name what_changed_security`. A test fails for any table without forced row-level security and a policy for each command.
3. Never edit a migration that has been deployed.

## How it works

**Access.** Every page, action and route checks the session and role. Each query then runs in a transaction that carries the verified user ID (`withUser` in `src/db/client.ts`), and PostgreSQL row-level security filters it. The policies read the role and team from the database.

| Database role | Used by |
|---|---|
| `app_migrator` | The one-off migration job. Owns the tables |
| `app_user` | The app. Always filtered by row-level security |
| `app_auth` | Signing in only |
| `app_definer` | Owns helper functions. Cannot log in |
| `app_backup` | Backups. Read-only |

**Rules in the database.** Triggers and constraints in `drizzle/` set attendance times from the database clock and enforce one open session, the steps of a task and who approves it, the Drive link rule, leave notice and balances, and who may decide what.

**Good to know**

- After 14 hours (configurable) an open session is flagged. Its hours count as zero until a correction is approved.
- Employees and managers check in. Until they do, every page reminds them, except on days off and leave. Admins do not check in.
- Signing out also checks out, and the sign-in page then shows the time and the hours worked.
- Managers see their departments, teams and members under **My team**. Choose a name there, or under **Users** as an admin, to see that person's attendance, leave with approvals, and tasks. An admin can also correct sessions there.
- Managers can invite people to their own teams under **My team**. The account is always an employee account and works at once. Other roles and teams need an admin.
- A project belongs to one team and has a start and a due date. Its modules are tasks, and a task can have stages. All stages must be done before the task goes to review.
- A task has a key such as AX-12 and moves one step at a time: Backlog, To do, In progress, In review, Done. The assignee takes it up to the review. A manager of the team or an admin approves it, or sends it back with a comment. Only they can plan a task from the backlog or move one back.
- **Tasks** has a board, where cards can be dragged, a list that can be sorted, and a backlog.
- Managers can have tasks too. Nobody approves their own work: another manager of the team does, or an admin if there is none. Admins see each manager's work on the dashboard and on the manager's page under **Users**.
- The assignee presses **Start** on a task to record time. One task runs at a time, only while the person is checked in. A break pauses it, and checking out stops it. After a forgotten check-out, the running time counts as zero.
- Managers and admins see the time per task on their dashboard, on the task, on the person's page and under **Reports → Time on tasks**.
- Everyone has a guide with pictures, and a short tour that starts at the first sign-in. The texts are in `src/features/guide`.
- An admin decides on a manager's own leave and attendance corrections.
- Any manager of a team can decide its requests. An admin decides for managers and for teams without one; otherwise an admin decision is an override with a reason.
- An employee who changes team takes their attendance and leave history to the new manager. Tasks stay with the old team.
- Adding a holiday does not recalculate leave that was already requested.
- Unused days are carried forward when the new leave year begins. Later changes to the old year need a balance adjustment by an admin.
- With the `SMTP_…` values set, users can reset a forgotten password by email, and **Company settings → Email** sends a test. Without them, an admin resets passwords. New users get a welcome email with their sign-in details, and so do people whose sign-up is approved. Managers get an email when someone in their team applies for leave or asks to cancel it (admins, if there is no manager), and the person gets one with the decision. No other emails are sent. The texts are in `welcome-mail.ts` and `leave-mail.ts` under `src/features`.
- An admin can delete a user who has no attendance, leave, task or admin records. Anyone else can only be deactivated, so history stays complete.
- People can ask for an account on the sign-in page. It is only a request: an admin chooses the role and team and approves or rejects it under **Users**. Email addresses are not verified, so check that the person really sent it.
- Not included: payroll, screen monitoring, GPS tracking, chat and a mobile app.
