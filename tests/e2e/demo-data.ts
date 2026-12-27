import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Client } from "pg";
import { url } from "./database";

export const DEMO_PASSWORD = "demo-password-1";
const HOUR = 3_600_000;

/** An invented company, for the pictures in the guide. */
export async function addDemoData(db: Client) {
  const password = await hashPassword(DEMO_PASSWORD);
  const one = async (text: string, values: unknown[]) => (await db.query(`${text} returning *`, values)).rows[0] as Record<string, string>;
  const at = (hoursAgo: number, daysAgo = 0) => new Date(Date.now() - hoursAgo * HOUR - daysAgo * 24 * HOUR);
  // A timezone in which it is the afternoon, so the pictures show a normal working day at any hour.
  const shift = 15 - new Date().getUTCHours();
  const timeZone = `Etc/GMT${shift > 0 ? "-" : "+"}${Math.abs(shift)}`;
  await db.query("update company_settings set timezone = $1", [timeZone]);
  const day = (offset: number) => new Date(Date.now() + offset * 24 * HOUR).toLocaleDateString("en-CA", { timeZone });

  const user = async (name: string, role: string, teamId: string | null) => {
    const id = randomUUID();
    const email = `${name.split(" ")[0]!.toLowerCase()}@example.test`;
    await db.query(`insert into auth."user" (id, name, email, email_verified) values ($1, $2, $3, true)`, [id, name, email]);
    await db.query(`insert into auth.account (account_id, provider_id, user_id, password) values ($1::text, 'credential', $1::text::uuid, $2)`, [id, password]);
    await db.query(`insert into profiles (user_id, role, team_id, name, email, phone, joining_date, must_change_password, tour_done_at, created_at)
      values ($1, $2, $3, $4, $5, '+91 90000 00000', $6, false, now(), now() - interval '12 days')`, [id, role, teamId, name, email, day(-200)]);
    return id;
  };
  // The day off is the day before yesterday, so today is a working day whenever the pictures are made.
  await db.query("update shift_settings set start_time = '10:00', end_time = '18:00', weekly_off_days = array[extract(isodow from ($1::date - 2))::smallint]", [day(0)]);
  const engineering = await one("insert into departments (name) values ('Engineering')", []);
  const media = await one("insert into departments (name) values ('Media')", []);
  const team = async (department: string, name: string) => (await one("insert into teams (department_id, name) values ($1, $2)", [department, name])).id!;
  const batch1 = await team(engineering.id!, "Batch 1");
  const batch2 = await team(engineering.id!, "Batch 2");
  const interns = await team(engineering.id!, "Interns");
  const video = await team(media.id!, "Video");
  await user("Asha Nair", "admin", null);
  const kavya = await user("Kavya Raman", "manager", null);
  const rahul = await user("Rahul Menon", "manager", null);
  await db.query("insert into team_managers (team_id, manager_id) values ($1, $4), ($2, $4), ($3, $4), ($5, $6)", [batch1, batch2, interns, kavya, video, rahul]);
  const arjun = await user("Arjun Das", "employee", batch1);
  const divya = await user("Divya Pillai", "employee", batch1);
  const farhan = await user("Farhan Ali", "employee", batch2);
  const meena = await user("Meena Iyer", "employee", batch2);
  const nikhil = await user("Nikhil Rao", "employee", interns);
  const sana = await user("Sana Thomas", "employee", interns);
  const vikram = await user("Vikram Shah", "employee", video);
  const leela = await user("Leela Bose", "employee", video);

  const project = async (teamId: string, by: string, name: string, description: string, start: number, due: number) =>
    (await one("insert into projects (team_id, name, description, start_date, due_date, created_by) values ($1, $2, $3, $4, $5, $6)", [teamId, name, description, day(start), day(due), by])).id!;
  const task = async (t: { team: string; project?: string; who: string; by?: string; title: string; status: string; priority?: string; due: number; stages: [string, boolean][]; type?: string; description?: string }) => {
    const row = await one(`insert into tasks (team_id, project_id, assignee_id, title, description, priority, due_date, status, created_by, type, created_at)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() - interval '3 days')`,
    [t.team, t.project ?? null, t.who, t.title, t.description ?? null, t.priority ?? "medium", day(t.due), t.status, t.by ?? kavya, t.type ?? "general"]);
    for (const [i, [title, done]] of t.stages.entries()) {
      await db.query("insert into task_stages (task_id, title, position, done_at, done_by, created_by) values ($1, $2, $3, $4, $5, $6)", [row.id, title, i, done ? at(20 - i) : null, done ? t.who : null, t.by ?? kavya]);
    }
    return row.id!;
  };
  const time = (who: string, id: string, from: number, to: number | null, daysAgo = 0) =>
    db.query("insert into task_time_entries (user_id, task_id, started_at, ended_at) values ($1, $2, $3, $4)", [who, id, at(from, daysAgo), to === null ? null : at(to, daysAgo)]);

  const portal = await project(batch1, kavya, "Customer portal", "A portal where customers follow their orders and download invoices.", -2, 4);
  await project(interns, kavya, "Internal wiki", "Notes and how-tos for new joiners.", 2, 8);
  const app = await project(batch2, kavya, "Mobile check-in", "Let field staff check in from their phone.", -4, 2);
  await project(video, rahul, "Launch campaign", "Three reels and one long video for the launch.", -1, 5);
  const login = await task({
    team: batch1, project: portal, who: arjun, title: "Sign-in and accounts", status: "in_progress", priority: "high", due: 1,
    description: "Customers sign in with their email address and a one-time code. Lock the account after five wrong codes.",
    stages: [["Screen design", true], ["Email with the code", true], ["Lock after wrong codes", false], ["Tests", false]],
  });
  const orders = await task({ team: batch1, project: portal, who: divya, title: "Order list", status: "in_progress", due: 2, stages: [["Data model", true], ["List with filters", false], ["Empty and error states", false]] });
  const invoices = await task({ team: batch1, project: portal, who: arjun, title: "Invoice download", status: "todo", due: 4, stages: [["PDF layout", false], ["Download link", false]] });
  const landing = await task({ team: batch1, project: portal, who: divya, title: "Landing page", status: "completed", due: -1, stages: [["Text", true], ["Design", true], ["Build", true]] });
  const review = await task({ team: batch1, who: arjun, title: "Review pull requests", status: "in_progress", priority: "low", due: 0, stages: [] });
  await task({ team: batch1, project: portal, who: divya, title: "Password reset email is sent twice", status: "in_review", priority: "urgent", due: 0, type: "bug", stages: [["Find the cause", true], ["Fix and test", true]] });
  await task({ team: batch1, project: portal, who: kavya, title: "Plan the pilot with two customers", status: "in_progress", priority: "high", due: 3, type: "story", stages: [["Choose the customers", true], ["Agree the dates", false]] });
  await task({ team: batch1, project: portal, who: arjun, title: "Export orders to a spreadsheet", status: "backlog", priority: "low", due: 12, type: "story", stages: [] });
  const gps = await task({ team: batch2, project: app, who: farhan, title: "Location check", status: "in_progress", priority: "urgent", due: 0, stages: [["Ask for permission", true], ["Compare with the site", true], ["Show the result", false]] });
  const offline = await task({ team: batch2, project: app, who: meena, title: "Offline queue", status: "todo", due: 1, stages: [["Save locally", false], ["Send later", false]] });
  const course = await task({ team: interns, who: nikhil, title: "Finish the onboarding course", status: "in_progress", due: 3, stages: [["Part 1", true], ["Part 2", false]] });
  const reel = await task({ team: video, who: vikram, by: rahul, title: "Edit the launch reel", status: "in_progress", priority: "high", due: 1, type: "video_edit", stages: [["Rough cut", true], ["Captions", false], ["Export", false]] });
  void invoices; void offline;

  for (let d = 1; d <= 9; d++) {
    for (const [i, id] of [kavya, rahul, arjun, divya, farhan, meena, nikhil, sana, vikram, leela].entries()) {
      const s = await one("insert into work_sessions (user_id, work_date, check_in_at, check_out_at) values ($1, $2, $3, $4)", [id, day(-d), at(6.9 - (i % 4) * 0.1, d), at(-2 - (i % 3) * 0.1, d)]);
      await db.query("insert into breaks (session_id, start_at, end_at) values ($1, $2, $3)", [s.id, at(3, d), at(2.3, d)]);
    }
  }
  const session = async (who: string, from: number, to: number | null, breaks: [number, number | null][]) => {
    const s = await one("insert into work_sessions (user_id, work_date, check_in_at, check_out_at) values ($1, $2, $3, $4)", [who, day(0), at(from), to === null ? null : at(to)]);
    for (const [a, b] of breaks) await db.query("insert into breaks (session_id, start_at, end_at) values ($1, $2, $3)", [s.id, at(a), b === null ? null : at(b)]);
  };
  await session(kavya, 6.4, null, [[3, 2.6]]);
  await session(rahul, 6.1, null, []);
  await session(arjun, 6.2, null, [[4.4, 4.2], [2.9, 2.2]]);
  await session(divya, 6.0, null, [[2.9, 2.2]]);
  await session(farhan, 6.3, null, [[4, 3.8], [2.6, 2], [0.2, null]]);
  await session(nikhil, 5.6, null, [[2.5, 2]]);
  await session(vikram, 6.5, 0.3, [[3, 2.3]]);
  await time(arjun, login, 3, 1, 1);
  await time(arjun, login, 6.1, 4.4);
  await time(arjun, review, 4.2, 2.9);
  await time(arjun, login, 2.2, null);
  await time(divya, landing, 7, 2, 1);
  await time(divya, orders, 5.9, 2.9);
  await time(divya, orders, 2.2, null);
  await time(farhan, gps, 6.2, 4);
  await time(farhan, gps, 2, 0.2);
  await time(nikhil, course, 5.4, 2.5);
  await time(vikram, reel, 6.3, 3);

  // Leave goes through the rules of the app, which count the days and update the balance.
  const asUser = new Client({ connectionString: url("app_user") });
  await asUser.connect();
  const { rows: types } = await db.query("select id, name from leave_types");
  const type = (name: string) => types.find((t) => t.name === name)?.id ?? types[0].id;
  const leave = async (who: string, name: string, from: number, to: number, reason: string, approver?: string) => {
    const as = async (id: string, text: string, values: unknown[]) => {
      await asUser.query("begin");
      await asUser.query("select set_config('app.user_id', $1, true)", [id]);
      const result = await asUser.query(text, values);
      await asUser.query("commit");
      return result.rows[0]?.id as string;
    };
    const id = await as(who, "insert into leave_requests (user_id, leave_type_id, start_date, end_date, day_part, reason) values ($1, $2, $3, $4, 'full', $5) returning id", [who, type(name), day(from), day(to), reason]);
    if (approver) await as(approver, "update leave_requests set status = 'approved' where id = $1", [id]);
  };
  await leave(meena, "Sick", 0, 0, "Fever", kavya);
  await leave(sana, "Casual", 9, 11, "Family function");
  await leave(arjun, "Casual", 16, 17, "Travel to my home town", kavya);
  await asUser.end();
  return { login, portal };
}
