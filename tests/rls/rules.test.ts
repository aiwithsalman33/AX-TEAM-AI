import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, closePools, createCompany, createUser, insertId, owner, query, workday, type Company } from "../helpers";

let c: Company;
let casual: string;
beforeAll(async () => {
  c = await createCompany();
  casual = (await owner.query("select id from leave_types where name = 'Casual'")).rows[0]!.id;
});
afterAll(closePools);

const checkIn = (user: string) =>
  query(user, "insert into work_sessions (user_id, work_date, check_in_at) values ($1, '2000-01-01', '2000-01-01') returning *", [user]);

describe("attendance", () => {
  it("ten simultaneous check-ins create one session, stamped by the database clock", async () => {
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => checkIn(c.alice)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { rows } = await query(c.alice, "select check_in_at from work_sessions");
    expect(rows).toHaveLength(1);
    expect(Math.abs(Date.now() - rows[0]!.check_in_at.getTime())).toBeLessThan(60_000);
  });

  it("allows one open break, and none after check-out", async () => {
    const id = (await checkIn(c.amir)).rows[0]!.id;
    const start = () => query(c.amir, "insert into breaks (session_id, start_at) values ($1, '2000-01-01')", [id]);
    await start();
    await expect(start()).rejects.toThrow(/breaks_one_open/);
    await query(c.amir, "update breaks set end_at = now() where session_id = $1", [id]);
    await query(c.amir, "update work_sessions set check_out_at = '2000-01-01' where id = $1", [id]);
    await expect(start()).rejects.toThrow(/no open session/);
  });

  it("recorded times cannot be rewritten", async () => {
    await expect(query(c.amir, "update work_sessions set check_in_at = '2000-01-01'")).rejects.toThrow(/closed/);
    await expect(query(c.alice, "update work_sessions set check_in_at = '2000-01-01', check_out_at = now()")).rejects.toThrow(/Only check-out/);
  });

  it("a flagged session no longer blocks the next check-in", async () => {
    await owner.query("update work_sessions set flagged_at = now() where user_id = $1", [c.alice]);
    expect((await checkIn(c.alice)).rowCount).toBe(1);
  });

  it("managers check in too, admins do not", async () => {
    expect((await checkIn(c.managerA)).rowCount).toBe(1);
    await expect(checkIn(c.admin)).rejects.toThrow(/row-level security/);
  });
});

describe("attendance corrections", () => {
  it("are decided by a manager or admin, never by the employee, and only once", async () => {
    const { rows } = await query(c.amir, `insert into correction_requests
      (user_id, work_date, proposed_check_in_at, proposed_check_out_at, reason, status)
      values ($1, '2026-02-03', '2026-02-03T04:00Z', '2026-02-03T12:00Z', 'Forgot to check in', 'approved') returning id, status`, [c.amir]);
    const { id, status } = rows[0]!;
    expect(status).toBe("pending");
    const set = (user: string, change: string) => query(user, `update correction_requests set ${change} where id = $1`, [id]);
    await expect(set(c.amir, "status = 'approved'")).rejects.toThrow(/your own/);
    await expect(set(c.managerA, "reason = 'x', status = 'approved'")).rejects.toThrow(/cannot be edited/);
    expect((await set(c.managerB, "status = 'approved'")).rowCount).toBe(0);
    await set(c.managerA, "status = 'rejected'");
    await expect(set(c.admin, "status = 'approved'")).rejects.toThrow(/already been decided/);
  });
});

describe("leave", () => {
  const apply = async (user: string, start: string, end = start, part = "full") =>
    (await query(user, "insert into leave_requests (user_id, leave_type_id, start_date, end_date, day_part, reason, status) values ($1, $2, $3, $4, $5, 'Trip', 'approved') returning id, status",
      [user, casual, start, end, part])).rows[0] as { id: string; status: string };
  const set = (user: string, id: string, change: string) => query(user, `update leave_requests set ${change} where id = $1`, [id]);

  it("always starts as pending and cannot be approved by the applicant", async () => {
    const request = await apply(c.alice, workday(0));
    expect(request.status).toBe("pending");
    await expect(set(c.alice, request.id, "status = 'approved'")).rejects.toThrow(/your own/);
    const own = await apply(c.managerA, workday(0));
    await expect(set(c.managerA, own.id, "status = 'approved'")).rejects.toThrow(/your own/);
    expect((await set(c.admin, own.id, "status = 'approved'")).rowCount).toBe(1);
  });

  it("blocks overlaps but allows two different halves of one day", async () => {
    await apply(c.amir, workday(1), workday(3));
    await expect(apply(c.amir, workday(3), workday(4))).rejects.toThrow(/no_overlap/);
    await apply(c.amir, workday(8), workday(8), "first_half");
    await apply(c.amir, workday(8), workday(8), "second_half");
    await expect(apply(c.amir, workday(8))).rejects.toThrow(/no_overlap/);
  });

  it("records who decided, and a rejection needs a reason", async () => {
    const { id } = await apply(c.alice, workday(10));
    await expect(set(c.managerA, id, "status = 'rejected'")).rejects.toThrow(/rejection_note/);
    await set(c.managerA, id, `status = 'rejected', decision_note = 'Busy week', decided_by = '${c.admin}'`);
    const { rows } = await owner.query("select decided_by from leave_requests where id = $1", [id]);
    expect(rows[0]!.decided_by).toBe(c.managerA);
  });

  it("cancelling approved leave needs approval", async () => {
    const { id } = await apply(c.alice, workday(11));
    await set(c.managerA, id, "status = 'approved'");
    await expect(set(c.alice, id, "status = 'cancelled'")).rejects.toThrow(/your own/);
    await expect(set(c.managerA, id, "status = 'cancelled'")).rejects.toThrow(/not allowed/);
    await set(c.alice, id, "cancellation_requested_at = now()");
    expect((await set(c.managerA, id, "status = 'cancelled'")).rowCount).toBe(1);
  });

  it("only an admin can override, with a reason", async () => {
    const { id } = await apply(c.alice, workday(14));
    await set(c.managerA, id, "status = 'rejected', decision_note = 'No'");
    await expect(set(c.managerA, id, "status = 'approved', is_override = true")).rejects.toThrow(/Only an admin/);
    await expect(set(c.admin, id, "status = 'approved', is_override = true, decision_note = null")).rejects.toThrow(/override_note/);
    expect((await set(c.admin, id, "status = 'approved', is_override = true, decision_note = 'Agreed by phone'")).rowCount).toBe(1);
  });
});

describe("tasks", () => {
  const createTask = async (type = "general") =>
    (await query(c.managerA, "insert into tasks (team_id, assignee_id, title, type, created_by) values ($1, $2, 'Edit', $3, $4) returning id", [c.teamA, c.alice, type, c.managerA])).rows[0]!.id as string;
  const set = (user: string, id: string, change: string) => query(user, `update tasks set ${change} where id = $1`, [id]);

  it("moves one step at a time, and only a manager approves it", async () => {
    const id = await createTask();
    await expect(set(c.alice, id, "status = 'in_review'")).rejects.toThrow(/one step at a time/);
    await expect(set(c.managerA, id, "status = 'completed'")).rejects.toThrow(/one step at a time/);
    await expect(set(c.alice, id, "title = 'Mine'")).rejects.toThrow(/only change the status/);
    await set(c.alice, id, "status = 'in_progress'");
    await expect(set(c.alice, id, "status = 'todo'")).rejects.toThrow(/manager or admin/);
    await set(c.alice, id, "status = 'in_review'");
    await expect(set(c.alice, id, "status = 'completed'")).rejects.toThrow(/must approve/);
    await set(c.managerA, id, "status = 'completed'");
    await expect(set(c.alice, id, "status = 'in_progress'")).rejects.toThrow(/manager or admin/);
    await set(c.managerA, id, "status = 'in_progress'");
    const { rows } = await query(c.alice, "select to_status, changed_by from task_status_history where task_id = $1 order by changed_at", [id]);
    expect(rows).toEqual([
      { to_status: "todo", changed_by: c.managerA },
      { to_status: "in_progress", changed_by: c.alice },
      { to_status: "in_review", changed_by: c.alice },
      { to_status: "completed", changed_by: c.managerA },
      { to_status: "in_progress", changed_by: c.managerA },
    ]);
  });

  it("starts in the backlog or in to do, and only a manager plans it", async () => {
    const add = async (status: string) => (await query(c.managerA, "insert into tasks (team_id, assignee_id, title, status, created_by) values ($1, $2, 'x', $3, $4) returning id, status, number", [c.teamA, c.alice, status, c.managerA])).rows[0]!;
    expect((await add("completed")).status).toBe("todo");
    const { id, status, number } = await add("backlog");
    expect(status).toBe("backlog");
    await expect(set(c.alice, id, "status = 'todo'")).rejects.toThrow(/plan this task/);
    await set(c.managerA, id, "status = 'todo'");
    await expect(set(c.admin, id, `number = ${number + 1000}`)).rejects.toThrow(/number/); // the key never changes
  });

  it("a manager can be given a task of their team, and cannot approve it", async () => {
    const add = (user: string, team: string, assignee: string) => query(user, "insert into tasks (team_id, assignee_id, title, created_by) values ($1, $2, 'Own', $3) returning id", [team, assignee, user]);
    await expect(add(c.admin, c.teamB, c.managerA)).rejects.toThrow(/active member or manager/);
    const id = (await add(c.admin, c.teamA, c.managerA)).rows[0]!.id as string;
    await set(c.managerA, id, "status = 'in_progress'");
    await set(c.managerA, id, "status = 'in_review'");
    await expect(set(c.managerA, id, "status = 'completed'")).rejects.toThrow(/your own work/);
    await expect(set(c.managerA, id, `status = 'completed', assignee_id = '${c.alice}'`)).rejects.toThrow(/your own work/);
    for (const user of [c.managerB, c.alice, c.bob]) expect((await query(user, "select 1 from tasks where id = $1", [id])).rowCount).toBe(0);
    expect((await set(c.admin, id, "status = 'completed'")).rowCount).toBe(1);
  });

  it("names of assignees reach only people who may see them", async () => {
    const id = await createTask();
    const name = async (user: string) => (await query(user, "select app.task_assignee($1) as name", [id])).rows[0]!.name;
    expect(await Promise.all([c.admin, c.managerA, c.alice, c.amir, c.managerB].map(name))).toEqual(["employee", "employee", "employee", null, null]);
    const people = async (user: string) => (await query(user, "select user_id from app.assignable_people() where team_id in ($1, $2)", [c.teamA, c.teamB])).rows.map((r) => r.user_id).sort();
    expect(await people(c.alice)).toEqual([]);
    expect(await people(c.managerA)).toEqual([c.managerA, c.alice, c.amir].sort());
    expect(await people(c.admin)).toEqual([c.managerA, c.managerB, c.alice, c.amir, c.bob].sort());
  });

  it("a video edit needs a Drive link before its review, and then keeps it", async () => {
    const id = await createTask("video_edit");
    await set(c.alice, id, "status = 'in_progress'");
    await expect(set(c.alice, id, "status = 'in_review'")).rejects.toThrow(/Drive link/);
    const link = (url: string) => query(c.alice, "insert into task_links (task_id, url, added_by) values ($1, $2, $3)", [id, url, c.alice]);
    for (const url of ["http://drive.google.com/x", "https://drive.google.com.evil.test/x", "https://evil.test/https://drive.google.com/x", "https://drive.google.com@evil.test/x", "javascript:alert(1)"]) {
      await expect(link(url)).rejects.toThrow(/drive_only/);
    }
    await link("https://drive.google.com/file/d/abc/view");
    await set(c.alice, id, "status = 'in_review'");
    await expect(query(c.alice, "delete from task_links where task_id = $1", [id])).rejects.toThrow(/must keep/);
    await set(c.managerA, id, "status = 'completed'");
    await expect(query(c.alice, "delete from task_links where task_id = $1", [id])).rejects.toThrow(/must keep/);
  });

  it("the assignee must belong to the team", async () => {
    const id = await createTask();
    await expect(set(c.managerA, id, `assignee_id = '${c.bob}'`)).rejects.toThrow(/member or manager of the team/);
  });
});

describe("accounts", () => {
  it("deactivation ends sessions and access at once", async () => {
    const user = await createUser("employee", c.teamA);
    await owner.query(`insert into auth.session (user_id, token, expires_at) values ($1, $2, now() + interval '1 day')`, [user, user]);
    await query(c.admin, "update profiles set deactivated_at = now() where user_id = $1", [user]);
    expect((await owner.query("select 1 from auth.session where user_id = $1", [user])).rowCount).toBe(0);
    expect((await query(user, "select 1 from profiles")).rowCount).toBe(0);
    expect((await query(user, "select 1 from leave_types")).rowCount).toBe(0);
  });

  it("a demoted manager loses the team immediately", async () => {
    const user = await createUser("manager");
    await query(c.admin, "insert into team_managers (team_id, manager_id) values ($1, $2)", [c.teamA, user]);
    expect((await query(user, "select 1 from profiles where team_id = $1", [c.teamA])).rowCount).toBeGreaterThan(1);
    await query(c.admin, "update profiles set role = 'employee', team_id = $1 where user_id = $2", [c.teamB, user]);
    expect((await query(user, "select 1 from profiles")).rowCount).toBe(1);
    expect((await owner.query("select 1 from team_managers where manager_id = $1", [user])).rowCount).toBe(0);
  });

  it("the last active admin cannot be removed", async () => {
    // Other test files create admins too, so this runs in a transaction that is rolled back.
    // The lock keeps them from adding one between the two updates, which would make both succeed.
    const attempt = as(c.admin, async (client) => {
      await client.query("lock table profiles in share row exclusive mode");
      await client.query("update profiles set deactivated_at = now() where role = 'admin' and user_id <> $1", [c.admin]);
      await client.query("update profiles set deactivated_at = now() where user_id = $1", [c.admin]);
    });
    await expect(attempt).rejects.toThrow(/last active admin/);
  });

  it("users with history cannot be deleted", async () => {
    await expect(owner.query(`delete from auth."user" where id = $1`, [c.alice])).rejects.toThrow(/foreign key/);
  });
});

describe("audit log", () => {
  it("records admin and manager changes with before and after, but not employee activity", async () => {
    const dept = await insertId("insert into departments (name) values ($1)", [`Audit ${c.deptA}`]);
    await query(c.admin, "update departments set archived_at = now() where id = $1", [dept]);
    const { rows } = await query(c.admin, "select actor_id, action, before, after from audit_log where entity_id = $1 and action = 'update'", [dept]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: c.admin, before: { archived_at: null } });
    expect(rows[0]!.after.archived_at).not.toBeNull();
    const own = await query(c.admin, "select 1 from audit_log where actor_id in ($1, $2)", [c.alice, c.amir]);
    expect(own.rowCount).toBe(0);
  });
});
