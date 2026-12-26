import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, closePools, createCompany, insertId, owner, query, workday, type Company } from "../helpers";

let c: Company;
/** For each table, the ID of one row about Alice (team A) and one about Bob (team B). */
const rowsOf: Record<string, { alice: string; bob: string }> = {};

async function seedFor(user: string, team: string, manager: string) {
  const session = await insertId(
    "insert into work_sessions (user_id, work_date, check_in_at, check_out_at) values ($1, '2026-02-02', '2026-02-02T04:00Z', '2026-02-02T12:00Z')", [user]);
  const correction = await insertId(
    `insert into correction_requests (user_id, session_id, work_date, proposed_check_in_at, proposed_check_out_at, reason)
     values ($1, $2, '2026-02-02', '2026-02-02T04:00Z', '2026-02-02T13:00Z', 'Forgot')`, [user, session]);
  const { rows } = await owner.query("select id from leave_types where name = 'Sick'");
  const leave = await insertId(
    `insert into leave_requests (user_id, leave_type_id, start_date, end_date, reason, certificate_url)
     values ($1, $2, '2026-03-02', '2026-03-05', 'Ill', 'https://drive.google.com/file/d/cert')`, [user, rows[0]!.id]);
  // Opened, with its yearly credit, when the user was created.
  const account = (await owner.query("select id from leave_accounts where user_id = $1 and leave_type_id = $2", [user, rows[0]!.id])).rows[0]!.id as string;
  const task = await insertId("insert into tasks (team_id, assignee_id, title, created_by) values ($1, $2, 'Task', $3)", [team, user, manager]);
  return {
    auth_events: await insertId("insert into auth_events (user_id, type) values ($1, 'login')", [user]),
    work_sessions: session,
    breaks: await insertId("insert into breaks (session_id, start_at, end_at) values ($1, '2026-02-02T06:00Z', '2026-02-02T06:30Z')", [session]),
    correction_requests: correction,
    attendance_changes: await insertId(
      "insert into attendance_changes (user_id, session_id, new_value, reason, changed_by) values ($1, $2, '{}', 'Fix', $3)", [user, session, manager]),
    leave_requests: leave,
    leave_request_days: await insertId("insert into leave_request_days (leave_request_id, date, amount, leave_year) values ($1, '2026-03-02', 1, 2026)", [leave]),
    leave_accounts: account,
    leave_ledger: (await owner.query("select id from leave_ledger where account_id = $1", [account])).rows[0]!.id as string,
    tasks: task,
    task_status_history: (await owner.query("select id from task_status_history where task_id = $1", [task])).rows[0]!.id as string,
    task_comments: await insertId("insert into task_comments (task_id, author_id, body) values ($1, $2, 'Hello')", [task, user]),
    task_links: await insertId("insert into task_links (task_id, url, added_by) values ($1, 'https://drive.google.com/x', $2)", [task, user]),
  };
}

beforeAll(async () => {
  c = await createCompany();
  const alice = await seedFor(c.alice, c.teamA, c.managerA);
  const bob = await seedFor(c.bob, c.teamB, c.managerB);
  for (const table of Object.keys(alice) as (keyof typeof alice)[]) {
    rowsOf[table] = { alice: alice[table], bob: bob[table] };
  }
});
afterAll(closePools);

const PERSONAL = [
  "auth_events", "work_sessions", "breaks", "correction_requests", "attendance_changes", "leave_requests",
  "leave_request_days", "leave_accounts", "leave_ledger", "tasks", "task_status_history", "task_comments", "task_links",
];

describe.each(PERSONAL)("%s", (table) => {
  const visible = async (user: string | null) => {
    const { alice, bob } = rowsOf[table]!;
    const { rows } = await query<{ id: string }>(user, `select id from ${table} where id in ($1, $2)`, [alice, bob]);
    return { alice: rows.some((r) => r.id === alice), bob: rows.some((r) => r.id === bob) };
  };

  it("employees see only their own rows", async () => {
    expect(await visible(c.alice)).toEqual({ alice: true, bob: false });
    expect(await visible(c.amir)).toEqual({ alice: false, bob: false });
  });
  it("managers see only their own team", async () => {
    expect(await visible(c.managerA)).toEqual({ alice: true, bob: false });
    expect(await visible(c.managerB)).toEqual({ alice: false, bob: true });
  });
  it("admins see everything", async () => {
    expect(await visible(c.admin)).toEqual({ alice: true, bob: true });
  });
  it("nobody sees anything without a user", async () => {
    expect(await visible(null)).toEqual({ alice: false, bob: false });
  });
  it("an outsider cannot delete the row", async () => {
    const id = rowsOf[table]!.alice;
    for (const user of [c.amir, c.bob, c.managerB]) {
      const deleted = await query(user, `delete from ${table} where id = $1`, [id]).then((r) => r.rowCount, () => 0);
      expect(deleted).toBe(0);
    }
  });
});

const UPDATES: [string, string][] = [
  ["work_sessions", "check_out_at = now()"],
  ["breaks", "end_at = now()"],
  ["correction_requests", "status = 'approved'"],
  ["leave_requests", "status = 'approved'"],
  ["tasks", "status = 'in_progress'"],
];

describe("changing other people's data", () => {
  it.each(UPDATES)("%s: a colleague, another team's employee and another manager change nothing", async (table, set) => {
    for (const user of [c.amir, c.bob, c.managerB]) {
      const { rowCount } = await query(user, `update ${table} set ${set} where id = $1`, [rowsOf[table]!.alice]);
      expect(rowCount).toBe(0);
    }
  });

  it("nobody can create records in someone else's name", async () => {
    const sick = (await owner.query("select id from leave_types where name = 'Sick'")).rows[0]!.id;
    for (const user of [c.amir, c.managerA, c.admin]) {
      await expect(query(user, "insert into work_sessions (user_id, work_date, check_in_at) values ($1, now(), now())", [c.alice])).rejects.toThrow(/row-level security/);
      await expect(query(user, "insert into leave_requests (user_id, leave_type_id, start_date, end_date, reason) values ($1, $2, current_date + 30, current_date + 30, 'x')", [c.alice, sick])).rejects.toThrow(/row-level security/);
    }
  });

  it("comments and links cannot be added to tasks the user cannot see, or under another name", async () => {
    const task = rowsOf.tasks!.alice;
    await expect(query(c.bob, "insert into task_comments (task_id, author_id, body) values ($1, $2, 'x')", [task, c.bob])).rejects.toThrow(/row-level security/);
    await expect(query(c.bob, "insert into task_links (task_id, added_by, url) values ($1, $2, 'https://drive.google.com/x')", [task, c.bob])).rejects.toThrow(/row-level security/);
    await expect(query(c.alice, "insert into task_comments (task_id, author_id, body) values ($1, $2, 'x')", [task, c.managerA])).rejects.toThrow(/row-level security/);
  });

  it("a manager cannot create a task in, or move one to, another team", async () => {
    await expect(query(c.managerA, "insert into tasks (team_id, title, created_by) values ($1, 'x', $2)", [c.teamB, c.managerA])).rejects.toThrow(/row-level security/);
    await expect(query(c.managerA, "update tasks set team_id = $1, assignee_id = null where id = $2", [c.teamB, rowsOf.tasks!.alice])).rejects.toThrow(/row-level security/);
  });

  it("append-only tables reject writes even from an admin", async () => {
    for (const table of ["audit_log", "attendance_changes", "leave_ledger", "task_status_history", "auth_events"]) {
      await expect(query(c.admin, `delete from ${table}`)).rejects.toThrow(/permission denied/);
      await expect(query(c.admin, `update ${table} set id = id`)).rejects.toThrow(/permission denied/);
      await expect(query(c.admin, `insert into ${table} default values`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("people", () => {
  const seen = async (user: string | null, table: string, column: string, among: string[]) =>
    (await query(user, `select ${column} as id from ${table} where ${column} = any($1)`, [among])).rows.map((r) => r.id).sort();

  it("limits profiles, teams and departments by role", async () => {
    const everyone = [c.admin, c.managerA, c.managerB, c.alice, c.amir, c.bob];
    expect(await seen(c.alice, "profiles", "user_id", everyone)).toEqual([c.alice]);
    expect(await seen(c.managerA, "profiles", "user_id", everyone)).toEqual([c.managerA, c.alice, c.amir].sort());
    expect(await seen(c.admin, "profiles", "user_id", everyone)).toEqual([...everyone].sort());
    expect(await seen(null, "profiles", "user_id", everyone)).toEqual([]);
    for (const user of [c.alice, c.managerA]) {
      expect(await seen(user, "teams", "id", [c.teamA, c.teamB])).toEqual([c.teamA]);
      expect(await seen(user, "departments", "id", [c.deptA, c.deptB])).toEqual([c.deptA]);
    }
  });

  it("only an admin manages departments, teams, users and settings", async () => {
    for (const user of [c.alice, c.managerA]) {
      await expect(query(user, "insert into departments (name) values ('Mine')")).rejects.toThrow(/row-level security/);
      await expect(query(user, "insert into team_managers (team_id, manager_id) values ($1, $2)", [c.teamB, c.managerA])).rejects.toThrow(/row-level security/);
      for (const statement of ["update teams set name = 'x'", "update company_settings set timezone = 'UTC'", "update leave_types set days_per_year = 99", "delete from team_managers"]) {
        expect((await query(user, statement)).rowCount).toBe(0);
      }
      expect((await query(user, "select * from audit_log")).rowCount).toBe(0);
    }
  });

  it("users edit their own name and phone but not their role, team or status", async () => {
    expect((await query(c.alice, "update profiles set phone = '123' where user_id = $1", [c.alice])).rowCount).toBe(1);
    for (const set of ["role = 'admin', team_id = null", `team_id = '${c.teamB}'`, "must_change_password = false", "email = 'x@example.test'"]) {
      await expect(query(c.alice, `update profiles set ${set} where user_id = $1`, [c.alice])).rejects.toThrow(/Only an admin/);
    }
    expect((await query(c.managerA, "update profiles set phone = '1' where user_id = $1", [c.alice])).rowCount).toBe(0);
  });

  it("a manager's own leave is visible to the admin but not to another manager", async () => {
    const casual = (await owner.query("select id from leave_types where name = 'Casual'")).rows[0]!.id;
    const { rows } = await query(c.managerA, "insert into leave_requests (user_id, leave_type_id, start_date, end_date, reason) values ($1, $2, $3, $3, 'Trip') returning id", [c.managerA, casual, workday(0)]);
    expect(await seen(c.managerB, "leave_requests", "id", [rows[0]!.id])).toEqual([]);
    expect(await seen(c.alice, "leave_requests", "id", [rows[0]!.id])).toEqual([]);
    expect(await seen(c.admin, "leave_requests", "id", [rows[0]!.id])).toEqual([rows[0]!.id]);
  });
});

describe("no user or a bad user", () => {
  it("returns nothing from every table", async () => {
    const { rows } = await owner.query("select tablename from pg_tables where schemaname = 'public'");
    expect(rows.length).toBeGreaterThan(20);
    for (const { tablename } of rows) {
      expect((await app.query(`select * from public.${tablename}`)).rowCount, tablename).toBe(0);
    }
  });
});
