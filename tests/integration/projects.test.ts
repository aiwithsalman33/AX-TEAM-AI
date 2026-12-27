import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/db/client";
import { checkIn, checkOut, liveBoard, resumeWork, startBreak } from "@/features/attendance/service";
import { createProject, listProjects, projectDetail, updateProject } from "@/features/projects/service";
import { buildReport } from "@/features/reports/service";
import { addStages, assignablePeople, countToReview, createTask, listTasks, pauseTask, requestChanges, setStageDone, setTaskStatus, startTask, taskDetail, taskExtras, tasksToReview, toIssues, updateTask } from "@/features/tasks/service";
import { finishTour } from "@/features/people/service";
import { applyForLeave, waitingFor } from "@/features/leave/service";
import type { CurrentUser } from "@/lib/session";
import { closePools, createCompany, owner, query, workday, type Company } from "../helpers";

let c: Company;
let project: string;
let own: string;
let other: string;
const task = (assigneeId: string, title: string, extra = {}) =>
  withUser(c.managerA, (tx) => createTask(tx, c.managerA, { teamId: c.teamA, assigneeId, title, type: "general", priority: "medium", projectId: project, ...extra }));
const extras = (user: string, id: string) => withUser(user, async (tx) => (await taskExtras(tx, [id]))(id));
/** Moves everything that was recorded so far one hour into the past. */
const oneHourLater = async (user: string) => {
  await owner.query("update work_sessions set check_in_at = check_in_at - interval '1 hour', check_out_at = check_out_at - interval '1 hour' where user_id = $1", [user]);
  await owner.query("update breaks set start_at = start_at - interval '1 hour', end_at = end_at - interval '1 hour' where session_id in (select id from work_sessions where user_id = $1)", [user]);
  await owner.query("update task_time_entries set started_at = started_at - interval '1 hour', ended_at = ended_at - interval '1 hour' where user_id = $1", [user]);
};
const hours = async (user: string, id: string) => Math.round((await extras(user, id)).ms / 36_000) / 100;

beforeAll(async () => {
  c = await createCompany();
  project = await withUser(c.managerA, (tx) => createProject(tx, c.managerA, { teamId: c.teamA, name: "Portal", startDate: "2026-03-02", dueDate: "2026-03-08" }));
  own = await task(c.alice, "Sign-in", { stages: ["Design", "Build"] });
  other = await task(c.amir, "Orders");
});
afterAll(closePools);

describe("projects", () => {
  it("are visible to the team, its manager and the admin only", async () => {
    const seen = async (user: string) => (await withUser(user, (tx) => listProjects(tx))).filter((p) => p.project.id === project).length;
    expect(await Promise.all([c.admin, c.managerA, c.alice, c.amir, c.managerB, c.bob].map(seen))).toEqual([1, 1, 1, 1, 0, 0]);
    expect(await withUser(c.bob, (tx) => projectDetail(tx, project))).toBeNull();
  });

  it("are created and changed by their managers only, and stay with their team", async () => {
    const input = { name: "x", startDate: "2026-03-02", dueDate: "2026-03-08" };
    for (const user of [c.alice, c.managerB]) {
      await expect(withUser(user, (tx) => createProject(tx, user, { ...input, teamId: c.teamA }))).rejects.toThrow();
      await expect(withUser(user, (tx) => updateProject(tx, project, input))).rejects.toThrow("Project not found.");
    }
    await expect(query(c.admin, "update projects set team_id = $1 where id = $2", [c.teamB, project])).rejects.toThrow(/stays with its team/);
    await expect(query(c.admin, "delete from projects where id = $1", [project])).rejects.toThrow(/permission denied/);
    await expect(withUser(c.managerA, (tx) => updateProject(tx, project, { ...input, dueDate: "2026-03-01" }))).rejects.toMatchObject({ cause: { constraint: "projects_dates" } });
  });

  it("show an employee the whole progress, but only their own modules", async () => {
    const detail = (await withUser(c.alice, (tx) => projectDetail(tx, project)))!;
    expect(detail.progress.total).toBe(2);
    expect(detail.modules.map((m) => m.task.title)).toEqual(["Sign-in"]);
    expect((await withUser(c.managerA, (tx) => projectDetail(tx, project)))!.modules).toHaveLength(2);
  });

  it("only take tasks of their own team", async () => {
    await expect(withUser(c.managerB, (tx) => createTask(tx, c.managerB, { teamId: c.teamB, title: "x", type: "general", priority: "low", projectId: project }))).rejects.toMatchObject({ cause: { message: "The project belongs to another team" } });
  });
});

describe("stages", () => {
  it("record who finished them, and must be done before the task", async () => {
    await withUser(c.alice, (tx) => setTaskStatus(tx, own, "in_progress"));
    const { stages } = await extras(c.alice, own);
    expect(stages.map((s) => s.title)).toEqual(["Design", "Build"]);
    await query(c.alice, "update task_stages set done_at = '2000-01-01', done_by = $1 where id = $2", [c.managerA, stages[0]!.id]);
    const after = (await extras(c.managerA, own)).stages[0]!;
    expect(after.doneBy).toBe(c.alice);
    expect(Date.now() - after.doneAt!.getTime()).toBeLessThan(60_000);
    await expect(withUser(c.alice, (tx) => setTaskStatus(tx, own, "in_review"))).rejects.toMatchObject({ cause: { message: expect.stringContaining("Finish every stage") } });
  });

  it("cannot be seen, changed or renamed by others", async () => {
    const { rows } = await owner.query("select id from task_stages where task_id = $1 order by position", [own]);
    for (const user of [c.amir, c.bob, c.managerB]) {
      expect((await query(user, "select 1 from task_stages where task_id = $1", [own])).rowCount).toBe(0);
      await expect(withUser(user, (tx) => setStageDone(tx, rows[1].id, true))).rejects.toThrow("Stage not found.");
      await expect(withUser(user, (tx) => addStages(tx, own, user, ["x"]))).rejects.toThrow();
    }
    await expect(query(c.alice, "update task_stages set title = 'x' where id = $1", [rows[1].id])).rejects.toThrow(/Only the progress/);
    expect((await query(c.alice, "delete from task_stages where id = $1", [rows[1].id])).rowCount).toBe(0); // the manager added it
  });
});

describe("time on tasks", () => {
  it("needs a check-in and an own task", async () => {
    await expect(withUser(c.alice, (tx) => startTask(tx, own))).rejects.toMatchObject({ cause: { message: expect.stringContaining("Check in before") } });
    await withUser(c.alice, (tx) => checkIn(tx, c.alice));
    await expect(withUser(c.alice, (tx) => startTask(tx, other))).rejects.toMatchObject({ cause: { message: expect.stringContaining("not assigned") } });
    await expect(query(c.alice, "insert into task_time_entries (user_id, task_id, started_at) values ($1, $2, now())", [c.alice, own])).rejects.toThrow(/permission denied/);
  });

  it("runs for one task at a time, and pauses during a break", async () => {
    const second = await task(c.alice, "Second");
    await withUser(c.alice, (tx) => startTask(tx, own));
    await withUser(c.alice, (tx) => startTask(tx, own)); // a double click changes nothing
    await oneHourLater(c.alice);
    await withUser(c.alice, (tx) => startTask(tx, second));
    expect((await extras(c.alice, own)).running).toBe(false);
    expect((await withUser(c.alice, (tx) => taskDetail(tx, second)))!.task.status).toBe("in_progress");
    await oneHourLater(c.alice);
    await withUser(c.alice, (tx) => startBreak(tx, c.alice));
    await expect(withUser(c.alice, (tx) => startTask(tx, own))).rejects.toMatchObject({ cause: { message: expect.stringContaining("End your break") } });
    await oneHourLater(c.alice);
    await withUser(c.alice, (tx) => resumeWork(tx, c.alice));
    expect((await extras(c.alice, second)).running).toBe(true);
    await oneHourLater(c.alice);
    await withUser(c.alice, pauseTask);
    expect([await hours(c.managerA, own), await hours(c.managerA, second)]).toEqual([1, 2]);
    await owner.query("update tasks set archived_at = now() where id = $1", [second]);
  });

  it("does not continue after a break if it was paused before", async () => {
    await withUser(c.alice, (tx) => startBreak(tx, c.alice));
    await withUser(c.alice, (tx) => resumeWork(tx, c.alice));
    expect((await owner.query("select 1 from task_time_entries where user_id = $1 and ended_at is null", [c.alice])).rowCount).toBe(0);
  });

  it("shows managers the breaks and today's tasks, and nobody else's manager", async () => {
    await withUser(c.alice, (tx) => startTask(tx, own));
    const row = (await withUser(c.managerA, (tx) => liveBoard(tx))).board.find((p) => p.id === c.alice)!;
    expect(row.breakCount).toBe(2);
    expect(row.tasks[0]).toMatchObject({ title: "Sign-in", running: true });
    expect((await query(c.managerB, "select 1 from task_time_entries where user_id = $1", [c.alice])).rowCount).toBe(0);
    expect((await query(c.amir, "select 1 from task_time_entries where user_id = $1", [c.alice])).rowCount).toBe(0);
  });

  it("stops at check-out, on review and on reassignment", async () => {
    await withUser(c.alice, (tx) => checkOut(tx, c.alice));
    expect((await extras(c.alice, own)).running).toBe(false);
    await withUser(c.alice, (tx) => checkIn(tx, c.alice));
    await withUser(c.alice, (tx) => startTask(tx, own));
    for (const s of (await extras(c.alice, own)).stages.filter((s) => !s.doneAt)) await withUser(c.alice, (tx) => setStageDone(tx, s.id, true));
    await withUser(c.alice, (tx) => setTaskStatus(tx, own, "in_review"));
    expect((await extras(c.alice, own)).running).toBe(false);
    const third = await task(c.alice, "Third");
    await withUser(c.alice, (tx) => startTask(tx, third));
    await withUser(c.managerA, (tx) => updateTask(tx, third, { teamId: c.teamA, assigneeId: c.amir, title: "Third", type: "general", priority: "medium" }));
    expect((await extras(c.managerA, third)).running).toBe(false);
  });

  it("counts nothing for a forgotten check-out", async () => {
    await withUser(c.amir, (tx) => checkIn(tx, c.amir));
    await withUser(c.amir, (tx) => startTask(tx, other));
    for (let i = 0; i < 30; i++) await oneHourLater(c.amir);
    await withUser(c.managerA, (tx) => liveBoard(tx)); // flags the session
    expect(await extras(c.managerA, other)).toMatchObject({ running: false, ms: 0 });
  });

  it("appears in the report by day, person and task", async () => {
    const report = await withUser(c.managerA, (tx) => buildReport(tx, "time", { from: "2000-01-01", to: "2100-01-01" }));
    expect(report.header).toEqual(["Date", "Employee", "Department", "Team", "Project", "Task", "Hours"]);
    expect(report.rows.some((r) => r[4] === "Portal" && r[5] === "Sign-in" && Number(r[6]) >= 1)).toBe(true);
    expect((await withUser(c.bob, (tx) => buildReport(tx, "time", { from: "2000-01-01", to: "2100-01-01" }))).rows).toEqual([]);
  });
});

describe("review", () => {
  const as = (id: string, role: string) => ({ id, role }) as CurrentUser;

  it("waits for the manager of the team, and goes back with a comment", async () => {
    const ids = async (user: CurrentUser) => (await withUser(user.id, (tx) => tasksToReview(tx, user))).map((t) => t.task.id);
    expect(await ids(as(c.managerA, "manager"))).toEqual([own]);
    expect(await withUser(c.managerA, (tx) => countToReview(tx, as(c.managerA, "manager")))).toBe(1);
    expect(await ids(as(c.managerB, "manager"))).toEqual([]);
    expect(await ids(as(c.alice, "employee"))).toEqual([]);
    expect(await ids(as(c.admin, "admin"))).not.toContain(own); // its manager decides
    await expect(withUser(c.managerB, (tx) => requestChanges(tx, own, c.managerB, "x"))).rejects.toThrow("not in review");
    await withUser(c.managerA, (tx) => requestChanges(tx, own, c.managerA, "Use the new logo"));
    const detail = (await withUser(c.alice, (tx) => taskDetail(tx, own)))!;
    expect(detail.task.status).toBe("in_progress");
    expect(detail.comments.at(-1)!.body).toBe("Changes requested: Use the new logo");
    await withUser(c.alice, (tx) => setTaskStatus(tx, own, "in_review"));
    await withUser(c.managerA, (tx) => setTaskStatus(tx, own, "completed"));
  });

  it("of a manager's own work goes to the admin, who sees who did it", async () => {
    const id = await withUser(c.managerA, (tx) => createTask(tx, c.managerA, { teamId: c.teamA, assigneeId: c.managerA, title: "Plan the quarter", type: "story", priority: "high" }));
    await withUser(c.managerA, (tx) => checkIn(tx, c.managerA));
    await withUser(c.managerA, (tx) => startTask(tx, id));
    await withUser(c.managerA, (tx) => setTaskStatus(tx, id, "in_review"));
    await expect(withUser(c.managerA, (tx) => startTask(tx, id))).rejects.toMatchObject({ cause: { message: "This task is in review" } });
    expect(await withUser(c.managerA, (tx) => countToReview(tx, as(c.managerA, "manager")))).toBe(0);
    const [mine] = await withUser(c.managerA, async (tx) => toIssues(tx, as(c.managerA, "manager"), await listTasks(tx, { assigneeId: c.managerA }), "2026-01-01"));
    expect(mine).toMatchObject({ assignee: "manager", moves: ["backlog", "todo", "in_progress"], timer: false });
    const waiting = await withUser(c.admin, async (tx) => toIssues(tx, as(c.admin, "admin"), await tasksToReview(tx, as(c.admin, "admin")), "2026-01-01"));
    expect(waiting.find((t) => t.id === id)).toMatchObject({ assignee: "manager", moves: ["backlog", "todo", "in_progress", "completed"] });

    // With a second manager in the team, that one decides, and both see each other's names.
    await owner.query("insert into team_managers (team_id, manager_id) values ($1, $2)", [c.teamA, c.managerB]);
    expect((await withUser(c.managerB, (tx) => tasksToReview(tx, as(c.managerB, "manager")))).map((t) => [t.task.id, t.assignee])).toEqual([[id, "manager"]]);
    expect((await withUser(c.admin, (tx) => tasksToReview(tx, as(c.admin, "admin")))).map((t) => t.task.id)).not.toContain(id);
    expect((await withUser(c.managerA, assignablePeople)).map((p) => p.id)).toContain(c.managerB);
    await owner.query("delete from team_managers where team_id = $1 and manager_id = $2", [c.teamA, c.managerB]);
  });
});

describe("the task list", () => {
  it("searches by key and title, filters and sorts", async () => {
    const find = async (filter: Parameters<typeof listTasks>[1]) => (await withUser(c.managerA, (tx) => listTasks(tx, filter))).map((t) => t.task.title);
    const { rows } = await owner.query("select number from tasks where id = $1", [own]);
    expect(await find({ search: `ax-${rows[0].number}` })).toEqual(["Sign-in"]);
    expect(await find({ search: "SIGN" })).toEqual(["Sign-in"]);
    expect(await find({ search: "%" })).toEqual([]); // not a wildcard
    expect(await find({ type: "story" })).toEqual(["Plan the quarter"]);
    expect(await find({ projectId: project, statuses: ["completed"] })).toEqual(["Sign-in"]);
    expect(await find({ assigneeId: "none" })).toEqual([]);
    const byTitle = await find({ sort: "title", descending: true });
    expect(byTitle).toEqual(byTitle.toSorted().reverse());
    expect(await withUser(c.managerB, (tx) => listTasks(tx, { projectId: project }))).toEqual([]);
  });
});

describe("leave", () => {
  it("names the managers of the team as the ones to tell, else the admins, and only to the applicant", async () => {
    const apply = async (user: string, day: number) => withUser(user, async (tx) => applyForLeave(tx, user, {
      leaveTypeId: (await owner.query("select id from leave_types where name = 'Casual'")).rows[0].id, startDate: workday(day), endDate: workday(day), dayPart: "full", reason: "x",
    }));
    const approvers = async (user: string, id: string) => (await query<{ email: string }>(user, "select * from app.leave_approvers($1)", [id])).rows.map((r) => r.email);
    const alice = await apply(c.alice, 0);
    expect(await approvers(c.alice, alice)).toEqual([`${c.managerA}@example.test`]);
    expect(await approvers(c.amir, alice)).toEqual([]);
    const manager = await apply(c.managerA, 1);
    expect(await approvers(c.managerA, manager)).toContain(`${c.admin}@example.test`);
    const user = (id: string, role: string) => ({ id, role }) as CurrentUser;
    expect((await withUser(c.managerA, (tx) => waitingFor(tx, user(c.managerA, "manager"))))["/leave"]).toBe(1);
    expect((await withUser(c.managerB, (tx) => waitingFor(tx, user(c.managerB, "manager"))))["/leave"]).toBe(0);
  });
});

it("a user may only finish their own tour", async () => {
  await withUser(c.alice, (tx) => finishTour(tx, c.alice));
  await withUser(c.alice, (tx) => finishTour(tx, c.bob));
  const done = async (id: string) => (await owner.query("select tour_done_at from profiles where user_id = $1", [id])).rows[0].tour_done_at;
  expect(await done(c.alice)).not.toBeNull();
  expect(await done(c.bob)).toBeNull();
});
