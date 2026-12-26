import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/db/client";
import * as people from "@/features/people/service";
import { buildReport } from "@/features/reports/service";
import * as tasks from "@/features/tasks/service";
import { auth } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { closePools, createCompany, owner, query, type Company } from "../helpers";

let c: Company;
beforeAll(async () => {
  c = await createCompany();
});
afterAll(closePools);

const message = (promise: Promise<unknown>) => promise.then(() => "no error", (e) => userMessage(e));
let requests = 0;
/** Calls the real HTTP handler. Each call uses a new address unless one is given. */
const http = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  auth().handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000", "x-forwarded-for": `10.0.${Math.floor(++requests / 250)}.${requests % 250}`, ...headers },
  }));
const signIn = (email: string, password: string, headers?: Record<string, string>) => http("/sign-in/email", { email, password }, headers);
const cookieOf = (r: Response) => r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ");

const input = (email: string, extra: Partial<people.UserInput> = {}): people.UserInput =>
  ({ name: "New Person", email, role: "employee", teamId: c.teamA, managedTeamIds: [], joiningDate: "2026-01-01", ...extra });

describe("invites by a manager", () => {
  const invite = (user: string, email: string, teamId: string) => withUser(user, (tx) => people.inviteMember(tx, { name: "Invited", email, teamId, joiningDate: "2026-01-01" }));

  it("add an employee to an own team, who signs in with a temporary password", async () => {
    const { id, password } = await invite(c.managerA, "Invited@example.test", c.teamA);
    expect((await signIn("invited@example.test", password)).status).toBe(200);
    const { rows } = await query(c.managerA, "select role, team_id, must_change_password from profiles where user_id = $1", [id]);
    expect(rows).toEqual([{ role: "employee", team_id: c.teamA, must_change_password: true }]);
    expect((await query(c.admin, "select 1 from audit_log where entity_id = $1 and actor_id = $2", [id, c.managerA])).rowCount).toBeGreaterThan(0);
    expect(await message(invite(c.managerA, "invited@example.test", c.teamA))).toMatch(/email/i);
  });

  it("are refused for other teams and for anyone who is not a manager", async () => {
    for (const [user, team] of [[c.managerA, c.teamB], [c.alice, c.teamA], [c.admin, c.teamA]] as const) {
      expect(await message(invite(user, "refused@example.test", team))).toBe("You can only invite people to a team you manage.");
    }
    expect((await owner.query(`select 1 from auth."user" where email = 'refused@example.test'`)).rowCount).toBe(0);
  });
});

describe("accounts", () => {
  it("an admin creates a user who can sign in; the login and logout are recorded", async () => {
    const { id, password } = await withUser(c.admin, (tx) => people.createUser(tx, input("New.Person@example.test")));
    const response = await signIn("new.person@example.test", password);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=Lax/i);
    expect((await http("/sign-out", {}, { cookie: cookieOf(response) })).status).toBe(200);
    const { rows } = await query(id, "select type from auth_events order by created_at");
    expect(rows.map((r) => r.type)).toEqual(["login", "logout"]);
    expect((await owner.query("select 1 from work_sessions where user_id = $1", [id])).rowCount).toBe(0);
    expect((await owner.query("select must_change_password from profiles where user_id = $1", [id])).rows[0]!.must_change_password).toBe(true);
  });

  it("nobody else can create users, reset passwords or change emails", async () => {
    for (const user of [c.managerA, c.alice]) {
      expect(await message(withUser(user, (tx) => people.createUser(tx, input("x@example.test"))))).toBe("Only an admin can do this.");
      expect(await message(withUser(user, (tx) => people.resetPassword(tx, c.bob)))).toBe("Only an admin can do this.");
      await expect(query(user, "select app.change_email($1, 'x@example.test')", [c.bob])).rejects.toThrow(/Only an admin/);
    }
  });

  it("sign-up and password endpoints are closed", async () => {
    for (const path of ["/sign-up/email", "/change-password", "/update-user", "/delete-user", "/request-password-reset"]) {
      expect((await http(path, { name: "x", email: "x@example.test", password: "long-enough-password" })).status, path).toBe(404);
    }
  });

  it("deactivation ends the session at once and blocks signing in", async () => {
    const { id, password } = await withUser(c.admin, (tx) => people.createUser(tx, input("leaver@example.test")));
    const cookie = cookieOf(await signIn("leaver@example.test", password));
    const session = () => auth().api.getSession({ headers: new Headers({ cookie }) });
    expect(await session()).not.toBeNull();
    await withUser(c.admin, (tx) => people.setActive(tx, id, false));
    expect(await session()).toBeNull();
    expect((await signIn("leaver@example.test", password)).status).toBe(403);
  });

  it("a user without history can be deleted, even after signing in, and the email is free again", async () => {
    const { id, password } = await withUser(c.admin, (tx) => people.createUser(tx, input("mistake@example.test", { role: "manager", teamId: undefined, managedTeamIds: [c.teamB] })));
    const cookie = cookieOf(await signIn("mistake@example.test", password));
    await withUser(c.admin, (tx) => people.deleteUser(tx, id));
    expect(await auth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    expect((await signIn("mistake@example.test", password)).status).toBe(401);
    for (const [table, column] of [["profiles", "user_id"], ["leave_accounts", "user_id"], ["auth_events", "user_id"], ["team_managers", "manager_id"], [`auth."user"`, "id"], ["auth.account", "user_id"], ["auth.session", "user_id"]]) {
      expect((await owner.query(`select 1 from ${table} where ${column} = $1`, [id])).rowCount, table).toBe(0);
    }
    const { rows } = await query(c.admin, "select actor_id from audit_log where entity = 'profiles' and entity_id = $1 and action = 'delete'", [id]);
    expect(rows).toEqual([{ actor_id: c.admin }]);
    await withUser(c.admin, (tx) => people.createUser(tx, input("mistake@example.test")));
  });

  it("a user with history cannot be deleted, and nothing of theirs is lost", async () => {
    const remove = (by: string, id: string) => message(withUser(by, (tx) => people.deleteUser(tx, id)));
    const { id: worker } = await withUser(c.admin, (tx) => people.createUser(tx, input("worker@example.test")));
    await query(worker, "insert into work_sessions (user_id, work_date, check_in_at) values ($1, now(), now())", [worker]);
    const count = async () => (await owner.query("select (select count(*) from leave_accounts where user_id = $1) as accounts, (select count(*) from work_sessions where user_id = $1) as sessions", [worker])).rows[0];
    const before = await count();
    expect(await remove(c.admin, worker)).toMatch(/Deactivate them instead/);
    expect(await count()).toEqual(before);

    const { id: boss } = await withUser(c.admin, (tx) => people.createUser(tx, input("boss@example.test", { role: "admin", teamId: undefined })));
    await query(boss, "update teams set name = name || '!' where id = $1", [c.teamB]);
    expect(await remove(c.admin, boss)).toMatch(/Deactivate them instead/); // acted as an admin

    expect(await remove(c.admin, c.admin)).toBe("You cannot delete your own account.");
    for (const user of [c.managerA, c.alice]) expect(await remove(user, c.bob)).toBe("Only an admin can do this.");
    await expect(query(c.admin, "delete from profiles where user_id = $1", [c.bob])).rejects.toThrow(/permission denied/);
  });

  it("deleting a user does not collide with leave accounts being opened for everyone", async () => {
    const errors: string[] = [];
    for (let i = 0; i < 25; i++) {
      const { id } = await withUser(c.admin, (tx) => people.createUser(tx, input(`race${i}@example.test`)));
      await owner.query("delete from leave_ledger using leave_accounts a where a.id = account_id and a.user_id = $1", [id]);
      await owner.query("delete from leave_accounts where user_id = $1", [id]); // so that they are opened again
      const open = () => query(c.alice, "select app.ensure_leave_accounts()");
      const results = await Promise.allSettled([open(), withUser(c.admin, (tx) => people.deleteUser(tx, id)), open(), open()]);
      for (const r of results) if (r.status === "rejected") errors.push(userMessage(r.reason) ?? String(r.reason));
    }
    expect(errors).toEqual([]);
    expect((await owner.query("select 1 from profiles where email like 'race%'")).rowCount).toBe(0);
  }, 30_000);

  it("a password reset ends sessions and replaces the password", async () => {
    const { id, password } = await withUser(c.admin, (tx) => people.createUser(tx, input("reset@example.test")));
    const cookie = cookieOf(await signIn("reset@example.test", password));
    const next = await withUser(c.admin, (tx) => people.resetPassword(tx, id));
    expect(await auth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    expect((await signIn("reset@example.test", password)).status).toBe(401);
    expect((await signIn("reset@example.test", next)).status).toBe(200);
  });

  it("repeated failures lock the account for a while, even from different addresses", async () => {
    const { password } = await withUser(c.admin, (tx) => people.createUser(tx, input("target@example.test")));
    for (let i = 0; i < 10; i++) expect((await signIn("target@example.test", "wrong-password")).status).toBe(401);
    expect((await signIn("target@example.test", password)).status).toBe(429);
  });

  it("one address cannot send unlimited sign-in requests", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await signIn(`nobody${i}@example.test`, "wrong-password", { "x-forwarded-for": "10.9.9.9" })).status);
    expect(codes.at(-1)).toBe(429);
  }, 30_000);

  it("requests from another website are refused", async () => {
    const response = await http("/sign-out", {}, { Origin: "https://evil.test", cookie: "better-auth.session_token=x" });
    expect(response.status).toBe(403);
  });

  it("teams with members and departments with teams cannot be archived", async () => {
    expect(await message(withUser(c.admin, (tx) => people.setArchived(tx, "team", c.teamA, true)))).toMatch(/members of this team/);
    expect(await message(withUser(c.admin, (tx) => people.setArchived(tx, "department", c.deptA, true)))).toMatch(/teams in this department/);
  });

  it("an employee learns only the team name and its managers", async () => {
    expect(await withUser(c.alice, people.myTeam)).toMatchObject({ team: "Team A", managers: ["manager"] });
  });
});

describe("task details", () => {
  it("show names only to people who can see the task", async () => {
    const id = await withUser(c.managerA, (tx) => tasks.createTask(tx, c.managerA, { teamId: c.teamA, assigneeId: c.alice, title: "Reel", type: "general", priority: "high" }));
    await withUser(c.alice, (tx) => tasks.addComment(tx, id, c.alice, "On it"));
    const detail = await withUser(c.alice, (tx) => tasks.taskDetail(tx, id));
    expect(detail!.nameOf(c.managerA)).toBe("manager");
    expect(await withUser(c.bob, (tx) => tasks.taskDetail(tx, id))).toBeNull();
    expect((await query(c.bob, "select * from app.task_people($1)", [id])).rowCount).toBe(0);
  });
});

describe("reports", () => {
  it("contain only what the role may see", async () => {
    const filter = { from: "2026-06-01", to: "2026-06-05" };
    const names = async (user: string) => {
      const report = await withUser(user, (tx) => buildReport(tx, "attendance", filter));
      const { rows } = await owner.query("select user_id from profiles where user_id = any($1)", [[c.alice, c.amir, c.bob]]);
      expect(rows).toHaveLength(3);
      return new Set(report.rows.map((r) => `${r[2]}/${r[3]}`));
    };
    expect([...(await names(c.managerB))].every((n) => n.startsWith("Dept B"))).toBe(true);
    expect((await withUser(c.bob, (tx) => buildReport(tx, "attendance", filter))).rows).toHaveLength(5);
    expect((await names(c.admin)).size).toBeGreaterThanOrEqual(2);
    // Asking for another team by ID returns nothing.
    for (const kind of ["attendance", "tasks", "leave"] as const) {
      expect((await withUser(c.managerB, (tx) => buildReport(tx, kind, { ...filter, team: c.teamA }))).rows).toEqual([]);
    }
  });
});
