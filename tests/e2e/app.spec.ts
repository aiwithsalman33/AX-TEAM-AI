import { type Browser, expect, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { startSmtp } from "../smtp";
import { SMTP_PORT, url } from "./database";

test.describe.configure({ mode: "serial" });

const PASSWORD = "a-new-long-password";
const people = {
  manager: { name: "Meera Manager", email: "meera@example.test", temporary: "" },
  priya: { name: "Priya Editor", email: "priya@example.test", temporary: "" },
  omar: { name: "Omar Other", email: "omar@example.test", temporary: "" },
};
const isDayOff = () => new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "Asia/Kolkata" }).format() === "Sun";
const pages: Record<string, Page> = {};
const problems: string[] = [];
let db: Client;
let smtp: Awaited<ReturnType<typeof startSmtp>>;

async function open(browser: Browser, name: string, options = {}) {
  const page = await (await browser.newContext(options)).newPage();
  page.on("console", (m) => { if (m.type() === "error" && /Content.Security.Policy|hydrat/i.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  pages[name] = page;
  return page;
}

async function firstSignIn(page: Page, email: string, temporary: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(temporary);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/change-password/);
  await page.goto("/employee"); // the temporary password opens nothing else
  await expect(page).toHaveURL(/change-password/);
  await page.getByLabel("Current password").fill(temporary);
  await page.getByLabel("New password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Repeat the new password").fill(PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).toHaveURL(/\/(admin|manager|employee)$/);
  if (await tourSeen(email)) return;
  await expect(page.getByRole("dialog", { name: "Tour" })).toContainText("Welcome to Ax team"); // by itself, once
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByRole("button", { name: "Skip tour" }).click()]);
  await expect(page.getByRole("dialog", { name: "Tour" })).toHaveCount(0);
  expect(await tourSeen(email)).toBe(true);
}
const tourSeen = async (email: string) => (await db.query("select tour_done_at from profiles where email = $1", [email])).rows[0].tour_done_at !== null;

test.beforeAll(async () => {
  db = new Client({ connectionString: url("app_migrator") });
  await db.connect();
  smtp = await startSmtp(SMTP_PORT);
});
test.afterAll(async () => {
  await db.end();
  smtp.close();
  for (const page of Object.values(pages)) await page.context().close();
});

test("admin sets up the company", async ({ browser }) => {
  const page = await open(browser, "admin");
  await firstSignIn(page, "admin@example.test", "first-password");
  await page.goto("/admin/organisation");
  await page.getByRole("button", { name: "New department" }).click();
  await page.getByLabel("Name").fill("Media");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Media" })).toBeVisible();
  for (const team of ["Video", "Design"]) {
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Name").fill(team);
    await page.getByLabel("Department").selectOption({ label: "Media" });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("article", { name: team, exact: true })).toBeVisible();
  }
  await page.goto("/admin/users");
  for (const [key, team] of [["manager", ""], ["priya", "Media: Video"], ["omar", "Media: Design"]] as const) {
    const person = people[key];
    await page.getByRole("button", { name: "New user" }).click();
    await page.getByLabel("Name").fill(person.name);
    await page.getByLabel("Email").fill(person.email);
    await page.getByLabel("Joining date").fill("2025-01-01");
    if (team) await page.getByLabel("Team", { exact: true }).selectOption({ label: team });
    else {
      await page.getByLabel("Role").selectOption("manager");
      await page.getByLabel("Media: Video").check();
    }
    await page.getByRole("button", { name: "Create user" }).click();
    const toast = page.getByText(`${person.name} was created.`);
    person.temporary = (await toast.innerText()).split("password: ")[1]!.trim();
    await expect(page.getByRole("cell", { name: person.email })).toBeVisible();
  }
});

test("employee works a day on a phone", async ({ browser }) => {
  const page = await open(browser, "priya", { viewport: { width: 375, height: 700 }, isMobile: true, hasTouch: true });
  await firstSignIn(page, people.priya.email, people.priya.temporary);
  await expect(page.getByRole("region", { name: "Work timer" }).getByText("Not checked in", { exact: true })).toBeVisible(); // signing in does not check in
  await page.getByRole("button", { name: "Check in" }).dblclick();
  await expect(page.getByRole("button", { name: "Take break" })).toBeVisible();
  const { rows } = await db.query("select count(*)::int as n from work_sessions");
  expect(rows[0].n).toBe(1);

  const timer = page.getByRole("timer");
  await expect(timer).not.toHaveText("00:00:00");
  await page.getByRole("button", { name: "Take break" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  const frozen = await timer.innerText();
  await page.waitForTimeout(2500);
  expect(await timer.innerText()).toBe(frozen);
  await page.reload();
  await expect(timer).toHaveText(frozen);
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Take break" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("dialog")).toContainText("You checked in at");
  await page.keyboard.press("Escape");

  for (const path of ["/employee", "/employee/tasks", "/employee/tasks?view=list"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("manager assigns a video edit, which needs a Drive link", async ({ browser }) => {
  const page = await open(browser, "manager");
  await firstSignIn(page, people.manager.email, people.manager.temporary);
  const row = page.getByRole("row", { name: /Priya Editor/ });
  await expect(row.getByText("Working", { exact: true })).toBeVisible();
  await expect(page.getByText("Omar Other")).toHaveCount(0);
  await page.goto("/manager/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Title").fill("Edit the launch reel");
  await form.getByLabel("Assignee").selectOption({ label: "Priya Editor" });
  await form.getByLabel("Type").selectOption("video_edit");
  await form.getByLabel("Due date").fill("2026-01-05");
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Overdue", { exact: true })).toBeVisible();

  const priya = pages.priya!;
  await priya.goto("/employee/tasks");
  await priya.getByRole("button", { name: "Start" }).click();
  await priya.getByLabel("Status of AX-1").selectOption({ label: "In review" });
  await expect(priya.getByText("needs a Drive link").first()).toBeVisible();
  await priya.getByRole("button", { name: "Open task" }).click();
  await priya.getByLabel("Comment").fill("Ready for review");
  await priya.getByRole("button", { name: "Add comment" }).click();
  await expect(priya.getByText("Ready for review")).toBeVisible();
  await priya.getByRole("button", { name: "Send for review" }).click();
  const send = priya.getByRole("dialog");
  await send.getByLabel("Video link").fill("https://example.com/video");
  await send.getByRole("button", { name: "Send" }).click();
  await expect(send.getByText("Only https links on drive.google.com are accepted.")).toBeVisible();
  await send.getByLabel("Video link").fill("https://drive.google.com/file/d/abc/view");
  await send.getByRole("button", { name: "Send" }).click();
  await expect(priya.getByRole("link", { name: "Video for review" })).toBeVisible();
  await expect(priya.getByRole("button", { name: "Send for review" })).toHaveCount(0);
  await expect(priya.getByRole("button", { name: "Approve" })).toHaveCount(0);

  await page.goto("/manager");
  await expect(page.getByRole("link", { name: /^Tasks waiting: 1/ })).toBeVisible();
  await page.getByRole("link", { name: "Edit the launch reel" }).first().click();
  await page.getByRole("button", { name: "Request changes" }).click();
  await page.getByLabel("What to change").fill("Shorten the intro");
  await page.getByRole("button", { name: "Send back" }).click();
  await expect(page.getByText("Changes requested: Shorten the intro")).toBeVisible();
  await priya.reload();
  await expect(priya.getByText("Changes requested: Shorten the intro")).toBeVisible();
  await priya.getByRole("button", { name: "Send for review" }).click();
  await send.getByLabel("Link to the new version").fill("https://drive.google.com/file/d/second/view");
  await send.getByRole("button", { name: "Send" }).click();
  await expect(priya.getByRole("link", { name: "Video for review" })).toHaveCount(2);
  await expect(priya.getByRole("button", { name: "Send for review" })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByText("moved it from In review to Done")).toBeVisible();
});

test("tasks are planned in the backlog, dragged on the board and found in the list", async () => {
  const page = pages.manager!;
  await page.goto("/manager/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Title").fill("Plan the next quarter");
  await form.getByLabel("Assignee").selectOption({ label: "Meera Manager" }); // managers have tasks too
  await form.getByLabel("Add to").selectOption("backlog");
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Plan the next quarter" })).toHaveCount(0); // not on the board yet
  await page.getByRole("link", { name: "Backlog", exact: true }).click();
  await page.getByLabel("Status of AX-2").selectOption({ label: "To do" });
  await expect(page.getByText("The backlog is empty.")).toBeVisible();

  await page.getByRole("link", { name: "Board", exact: true }).click();
  const column = (name: string) => page.getByRole("region", { name, exact: true });
  const card = page.getByRole("article").filter({ hasText: "Plan the next quarter" });
  await expect(column("To do").getByText("Plan the next quarter")).toBeVisible();
  await card.dragTo(column("Done")); // two steps too far
  await expect(column("To do").getByText("Plan the next quarter")).toBeVisible();
  for (const step of ["In progress", "In review"]) {
    await expect(card).toHaveAttribute("draggable", "true"); // locked while a move is being saved
    await card.dragTo(column(step));
    await expect(column(step).getByText("Plan the next quarter")).toBeVisible();
    await expect(page.getByText(`Moved to ${step}.`)).toBeVisible();
  }
  await expect(page.getByLabel("Status of AX-2").getByRole("option", { name: "Done" })).toHaveCount(0); // not one's own work

  await page.getByRole("link", { name: "List", exact: true }).click();
  await expect(page).toHaveURL(/view=list/);
  await page.getByLabel("Search tasks").fill("ax-2");
  await page.getByLabel("Search tasks").press("Enter");
  await expect(page.getByRole("row")).toHaveCount(2);
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByRole("row")).toHaveCount(3);
  await page.getByLabel("Filter by type").selectOption({ label: "Video edit" });
  await expect(page).toHaveURL(/type=video_edit/);
  await expect(page.getByRole("row")).toHaveCount(2);

  const admin = pages.admin!;
  await admin.goto("/admin");
  await admin.getByRole("row", { name: /Meera Manager/ }).filter({ hasText: "meera@example.test" }).getByRole("link", { name: "Meera Manager" }).click();
  await expect(admin.getByRole("row", { name: /Plan the next quarter/ })).toContainText("AX-2");
  await admin.getByLabel("Status of AX-2").selectOption({ label: "Done" });
  await expect(admin.getByText("Moved to Done.")).toBeVisible();
});

test("a project is followed module by module, with stages and time", async () => {
  const manager = pages.manager!;
  await manager.goto("/manager/projects");
  await manager.getByRole("button", { name: "New project" }).click();
  await manager.getByLabel("Name").fill("Launch campaign");
  await manager.getByRole("button", { name: "Create project" }).click();
  await manager.getByRole("link", { name: /Launch campaign/ }).click();
  await expect(manager.getByText("Day 1 of 7")).toBeVisible();
  await manager.getByRole("button", { name: "Add module" }).click();
  const dialog = manager.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Teaser");
  await dialog.getByLabel("Assignee").selectOption({ label: "Priya Editor" });
  await dialog.getByLabel("Stages (optional)").fill("Script\nRough cut\n\n");
  await dialog.getByRole("button", { name: "Add module" }).click();
  await expect(manager.getByText("0 of 1", { exact: true })).toBeVisible();
  await expect(manager.getByText("0 of 2", { exact: true })).toBeVisible();

  const priya = pages.priya!;
  await priya.goto("/employee/tasks");
  await priya.getByRole("button", { name: "Start" }).click();
  await expect(priya.getByText(/, running/)).toBeVisible();
  await priya.getByRole("link", { name: "Teaser" }).click();
  await expect(priya).toHaveURL(/tasks\/[0-9a-f-]+$/);
  await priya.getByRole("button", { name: "Send for review" }).click();
  await expect(priya.getByRole("alert").filter({ hasText: "Finish every stage" })).toBeVisible();
  await priya.getByRole("button", { name: "Finish stage: Script" }).click();
  await expect(priya.getByText(/Done by Priya Editor/)).toHaveCount(1);

  await db.query("update task_time_entries set started_at = started_at - interval '3 hours' where ended_at is null");
  await manager.goto("/manager");
  const row = manager.getByRole("row", { name: /Priya Editor/ });
  await expect(row).toContainText("3h 00mTeaser (running)");
  await manager.goto("/manager/reports?kind=time");
  await expect(manager.getByRole("row", { name: /Launch campaign/ })).toContainText("Teaser");

  await priya.getByRole("button", { name: "Pause" }).click();
  await expect(priya.getByRole("button", { name: "Continue" })).toBeVisible();
  await priya.getByRole("button", { name: "Finish stage: Rough cut" }).click();
  await expect(priya.getByText(/Done by Priya Editor/)).toHaveCount(2);
  await priya.getByRole("button", { name: "Send for review" }).click();
  await expect(priya.getByRole("button", { name: "Send for review" })).toHaveCount(0);
  await manager.goto("/manager/projects");
  await manager.getByRole("link", { name: /Launch campaign/ }).click();
  await manager.getByLabel(/Status of AX-/).selectOption({ label: "Done" });
  await expect(manager.getByText("1 of 1", { exact: true })).toBeVisible();
  await priya.goto("/employee/projects");
  await expect(priya.getByText("1 of 1 modules done")).toBeVisible();
});

test("the theme and the tour can be chosen again", async () => {
  const page = pages.manager!;
  const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
  await page.goto("/settings");
  await page.getByRole("radio", { name: "Dark" }).click();
  expect(await dark()).toBe(true);
  await page.goto("/manager");
  expect(await dark()).toBe(true);
  await page.getByRole("button", { name: "Switch between light and dark theme" }).click();
  await page.reload();
  expect(await dark()).toBe(false);
  await page.goto("/guide");
  await page.getByRole("link", { name: "Take the tour" }).click();
  const tour = page.getByRole("dialog", { name: "Tour" });
  while (await tour.getByRole("button", { name: "Next" }).isVisible().catch(() => false) || !(await tour.getByRole("button", { name: "Finish" }).isVisible())) await tour.getByRole("button", { name: "Next" }).click();
  await tour.getByRole("button", { name: "Finish" }).click();
  await expect(tour).toHaveCount(0);
  await expect(page).toHaveURL(/\/manager$/);
});

test("leave is requested, approved and deducted", async () => {
  const day = new Date(Date.now() + 14 * 86_400_000);
  while (day.getUTCDay() !== 3) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  const priya = pages.priya!;
  await priya.goto("/employee/leave");
  await priya.getByRole("button", { name: "Apply for leave" }).click();
  await priya.getByLabel("Leave type").selectOption({ label: "Casual" });
  await priya.getByLabel("First day").fill(date);
  await priya.getByLabel("Last day").fill(date);
  await expect(priya.getByText("This request uses 1 day(s)")).toBeVisible();
  await priya.getByLabel("Reason").fill("Family event");
  await priya.getByRole("button", { name: "Send request" }).click();
  await expect(priya.getByText("An email was sent to Meera Manager.")).toBeVisible();
  await expect(priya.getByRole("cell", { name: "Pending" })).toBeVisible();
  const mailed = (to: string, subject: string) => expect.poll(() => smtp.messages.some((m) => m.includes(`To: ${to}`) && m.includes(`Subject: ${subject}`))).toBe(true);
  await mailed(people.manager.email, "Leave request from Priya Editor");

  const manager = pages.manager!;
  await manager.goto("/leave"); // the link in the email
  await expect(manager).toHaveURL(/\/manager\/leave$/);
  await expect(manager.getByRole("link", { name: /^Leave waiting: 1/ })).toBeVisible();
  await manager.getByRole("button", { name: "Approve" }).click();
  await expect(manager.getByText("No requests are waiting.")).toBeVisible();
  await expect(manager.getByRole("link", { name: /waiting:/ })).toHaveCount(0);
  await mailed(people.priya.email, "Your leave: approved");
  await priya.reload();
  await expect(priya.getByRole("cell", { name: "Approved" })).toBeVisible();
  const { rows } = await db.query("select sum(amount)::float as n from leave_ledger where kind = 'leave_debit'");
  expect(rows[0].n).toBe(-1);
});

test("a manager checks in, sees the team, and is checked out by signing out", async () => {
  const page = pages.manager!;
  await page.goto("/manager/team");
  await expect(page.getByText("You have not checked in today.")).toHaveCount(isDayOff() ? 0 : 1);
  await expect(page.getByRole("heading", { name: "Media" })).toBeVisible();
  await expect(page.getByText("Design")).toHaveCount(0);
  await page.getByRole("link", { name: "Priya Editor" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Priya Editor" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Family event/ })).toContainText("Meera Manager"); // who approved it
  await expect(page.getByRole("button", { name: "Override" })).toHaveCount(0);

  await page.goto("/manager");
  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByRole("button", { name: "Take break" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Check out and sign out" }).click();
  await expect(page).toHaveURL(/login/);
  await expect(page.getByRole("status")).toContainText("Checked out at");
  const { rows } = await db.query("select s.check_out_at from work_sessions s join profiles p on p.user_id = s.user_id where p.role = 'manager'");
  expect(rows).toHaveLength(1);
  expect(rows[0].check_out_at).not.toBeNull();
  await page.getByLabel("Email").fill(people.manager.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/manager$/);

  const admin = pages.admin!;
  await admin.goto("/admin");
  const row = admin.getByRole("row", { name: /Meera Manager/ }).first();
  await expect(row).toContainText("Checked out");
  await row.getByRole("link", { name: "Meera Manager" }).click();
  await expect(admin.getByText("Media: Video")).toBeVisible();
  await admin.goto("/admin/leave");
  await expect(admin.getByRole("heading", { name: /Leave balances/ })).toBeVisible();
});

test("nobody reaches other people's data by calling the server directly", async ({ browser, request }) => {
  const omar = await open(browser, "omar");
  await firstSignIn(omar, people.omar.email, people.omar.temporary);
  for (const path of ["/admin", "/admin/users", "/manager", "/admin/audit"]) {
    await omar.goto(path);
    await expect(omar).toHaveURL(/\/employee$/);
  }
  const { rows } = await db.query("select id from tasks limit 1");
  const { rows: priyaRow } = await db.query("select user_id from profiles where email = $1", [people.priya.email]);
  const { rows: omarRow } = await db.query("select user_id from profiles where email = $1", [people.omar.email]);
  await omar.goto(`/admin/users/${priyaRow[0].user_id}`);
  await expect(omar).toHaveURL(/\/employee$/);
  await pages.manager!.goto(`/manager/team/${omarRow[0].user_id}`); // not in this manager's team
  await expect(pages.manager!.getByText("Page not found")).toBeVisible();
  await omar.goto(`/employee/tasks/${rows[0].id}`);
  await expect(omar.getByText("Page not found")).toBeVisible();

  expect((await request.get("/api/reports/attendance")).status()).toBe(401);
  for (const kind of ["attendance", "tasks", "time", "leave"]) {
    const response = await omar.request.get(`/api/reports/${kind}`);
    expect(response.status()).toBe(200);
    expect(await response.text()).not.toMatch(/Priya|launch reel|Teaser/);
  }
  expect(await (await pages.manager!.request.get("/api/reports/attendance")).text()).not.toContain("Omar");

  // Record a real admin request, then send it again with the employee's and the manager's session.
  const admin = pages.admin!;
  await admin.goto("/admin/organisation");
  await admin.getByRole("button", { name: "New department" }).click();
  await admin.getByLabel("Name").fill("Finance");
  const [sent] = await Promise.all([
    admin.waitForRequest((r) => r.method() === "POST" && "next-action" in r.headers()),
    admin.getByRole("button", { name: "Save" }).click(),
  ]);
  await expect(admin.getByRole("heading", { name: "Finance" })).toBeVisible();
  const headers = Object.fromEntries(Object.entries(sent.headers()).filter(([k]) => !["cookie", "content-length", "host"].includes(k)));
  const body = Buffer.from(sent.postDataBuffer()!.toString("latin1").replace("Finance", "Hacked!"), "latin1");
  const departments = async () => (await db.query("select name from departments order by name")).rows.map((r) => r.name);
  for (const page of [omar, pages.manager!]) {
    const replay = await page.request.post(sent.url(), { headers, data: body });
    expect(await replay.text()).toContain("You do not have access to this.");
  }
  expect(await departments()).toEqual(["Finance", "Media"]);
  // The same request works for the admin, so the replay itself is valid.
  await admin.request.post(sent.url(), { headers, data: body });
  expect(await departments()).toContain("Hacked!");
});

test("a person signs up, and gets in only after an admin approves", async ({ browser }) => {
  const page = await open(browser, "nila");
  const email = "nila@example.test";
  const signIn = async () => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
  };
  await page.goto("/login");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/sign-up/);
  await page.getByLabel("Full name").fill("Nila New");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Repeat the password").fill("something-different");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("The passwords do not match.")).toBeVisible();
  await page.getByLabel("Repeat the password").fill(PASSWORD);
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/sign-up.png` });
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("status")).toContainText("Your request was sent");
  await signIn();
  await expect(page.getByText("wait for your admin to approve you")).toBeVisible();

  const admin = pages.admin!;
  await admin.goto("/admin");
  await expect(admin.getByText("1 person is waiting for approval.")).toBeVisible();
  await admin.getByRole("link", { name: "Review" }).click();
  await admin.getByRole("row", { name: /Nila New/ }).getByRole("button", { name: "Approve" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Team").selectOption({ index: 1 });
  if (process.env.SCREENSHOTS) await admin.screenshot({ path: `${process.env.SCREENSHOTS}/approve.png` });
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByText("Nila New was approved")).toBeVisible();
  await expect(admin.getByText("waiting for approval")).toHaveCount(0);
  await expect.poll(() => smtp.messages.some((m) => m.includes(`To: ${email}`) && m.includes("Welcome to the Axxeler team"))).toBe(true);
  await signIn();
  await expect(page).toHaveURL(/\/employee$/);
});

test("an admin chooses a password, and the new user gets a welcome email", async ({ browser }) => {
  const admin = pages.admin!;
  const email = "devi@example.test";
  await admin.goto("/admin/users");
  await admin.getByRole("button", { name: "New user" }).click();
  await admin.getByLabel("Name").fill("Devi Direct");
  await admin.getByLabel("Email").fill(email);
  await admin.getByLabel("Team", { exact: true }).selectOption({ index: 1 });
  await admin.getByLabel("Password (optional)").fill("picked-by-admin");
  if (process.env.SCREENSHOTS) await admin.screenshot({ path: `${process.env.SCREENSHOTS}/new-user.png` });
  await admin.getByRole("button", { name: "Create user" }).click();
  await expect(admin.getByText(`A welcome email was sent to ${email}. Temporary password: picked-by-admin`)).toBeVisible();
  const mail = smtp.messages.find((m) => m.includes(`To: ${email}`))!;
  for (const part of ["Subject: Welcome to the Axxeler team", "http://localhost:3100/login", "Temporary password: picked-by-admin", "Team: Media: Design"]) expect(mail).toContain(part);
  await firstSignIn(await open(browser, "devi"), email, "picked-by-admin");

  await admin.getByRole("row", { name: /Devi Direct/ }).getByRole("button", { name: "Set password" }).click();
  await admin.getByRole("dialog").getByLabel("Password (optional)").fill("second-from-admin");
  await admin.getByRole("dialog").getByRole("button", { name: "Set password" }).click();
  await expect(admin.getByText("Temporary password: second-from-admin")).toBeVisible();
  await pages.devi!.goto("/employee");
  await expect(pages.devi!).toHaveURL(/login/);
  await firstSignIn(pages.devi!, email, "second-from-admin");

  const remove = async (name: RegExp) => {
    admin.once("dialog", (d) => void d.accept());
    await admin.getByRole("row", { name }).getByRole("button", { name: "Delete" }).click();
  };
  await remove(/Priya Editor/);
  await expect(admin.getByRole("row", { name: /Priya Editor/ }).getByText("Deactivate them instead")).toBeVisible();
  if (process.env.SCREENSHOTS) await admin.screenshot({ path: `${process.env.SCREENSHOTS}/delete.png`, fullPage: true });
  await remove(/Devi Direct/);
  await expect(admin.getByText("User deleted.")).toBeVisible();
  await expect(admin.getByRole("row", { name: /Devi Direct/ })).toHaveCount(0);
  await pages.devi!.goto("/employee");
  await expect(pages.devi!).toHaveURL(/login/);
});

test("a manager invites a team member", async ({ browser }) => {
  const manager = pages.manager!;
  const email = "ivan@example.test";
  await manager.goto("/manager/team");
  await manager.getByRole("button", { name: "Invite member" }).click();
  await manager.getByLabel("Name").fill("Ivan Invited");
  await manager.getByLabel("Email").fill(email);
  await expect(manager.getByLabel("Team", { exact: true }).getByRole("option")).toHaveText(["Media: Video"]);
  if (process.env.SCREENSHOTS) await manager.screenshot({ path: `${process.env.SCREENSHOTS}/invite.png` });
  await manager.getByRole("button", { name: "Send invite" }).click();
  const toast = manager.getByText("Ivan Invited was added to your team.");
  const temporary = (await toast.innerText()).split("password: ")[1]!.trim();
  await expect(manager.getByRole("link", { name: "Ivan Invited" })).toBeVisible();
  await expect.poll(() => smtp.messages.some((m) => m.includes(`To: ${email}`) && m.includes(temporary))).toBe(true);
  await firstSignIn(await open(browser, "ivan"), email, temporary);
  await expect(pages.ivan!).toHaveURL(/\/employee$/);
});

test("a forgotten password is reset by email", async ({ browser }) => {
  const admin = pages.admin!;
  await admin.goto("/admin/settings");
  await admin.getByRole("button", { name: "Send test email" }).click();
  await expect.poll(() => smtp.messages.some((m) => m.includes("Subject: Test email"))).toBe(true);

  const page = await open(browser, "forgetful");
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page).toHaveURL(/forgot-password/); // the sign-in page has an email field too
  await page.getByLabel("Email").fill(people.omar.email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("status")).toContainText("a link is on its way");
  const link = () => smtp.messages.map((m) => /http:\/\/localhost:3100\/reset-password\?token=\w+/.exec(m)?.[0]).find(Boolean);
  await expect.poll(link).toBeTruthy();

  await page.goto(link()!);
  await page.getByLabel("New password", { exact: true }).fill("omars-other-password");
  await page.getByLabel("Repeat the new password").fill("omars-other-password");
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/reset.png` });
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toContainText("Your password is changed");
  await pages.omar!.goto("/employee");
  await expect(pages.omar!).toHaveURL(/login/); // signed out everywhere
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(people.omar.email);
  await page.getByLabel("Password").fill("omars-other-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/employee$/);
  pages.omar = page;
});

test("deactivating a user signs them out at once", async () => {
  const admin = pages.admin!;
  await admin.goto("/admin/users");
  admin.once("dialog", (d) => void d.accept());
  await admin.getByRole("row", { name: /Omar Other/ }).getByRole("button", { name: "Deactivate" }).click();
  await expect(admin.getByRole("row", { name: /Omar Other/ }).getByText("Deactivated", { exact: true })).toBeVisible();
  await pages.omar!.goto("/employee");
  await expect(pages.omar!).toHaveURL(/login/);
});

test("every page opens for its role without errors", async () => {
  const routes = {
    admin: ["", "/organisation", "/organisation?view=managers", "/projects", "/users", "/attendance", "/leave", "/tasks", "/tasks?view=list", "/tasks?view=nonsense&team=x&sort=x&assignee=x", "/reports", "/reports?kind=tasks", "/reports?kind=leave", "/reports?kind=time", "/settings", "/audit"],
    manager: ["", "/team", "/projects", "/my-work", "/attendance", "/leave", "/tasks", "/tasks?view=list&sort=due&dir=desc", "/tasks?view=backlog", "/reports"],
    priya: ["", "/projects", "/attendance", "/leave", "/tasks", "/reports"],
  };
  for (const [who, paths] of Object.entries(routes)) {
    const page = pages[who]!;
    if (who !== "priya") {
      const { rows } = await db.query("select user_id from profiles where email = $1", [people.priya.email]);
      paths.push(`${who === "admin" ? "/users" : "/team"}/${rows[0].user_id}`);
    }
    for (const path of paths) {
      const response = await page.goto(`/${who === "priya" ? "employee" : who}${path}`);
      expect(response!.status(), path).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page.getByText("could not be loaded")).toHaveCount(0);
      if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${who}${path.replaceAll(/[/?=]/g, "-")}.png`, fullPage: true });
    }
    await page.goto("/profile"); // the old address
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await page.goto("/guide");
    for (const image of await page.locator("main img").all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    }
  }
  const headers = (await pages.admin!.request.get("/login")).headers();
  expect(headers["content-security-policy"]).toContain("'nonce-");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(problems).toEqual([]);
});

test("forms cannot be sent before the page is ready", async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  for (const [path, button] of [["/login", "Sign in"], ["/forgot-password", "Send link"], ["/sign-up", "Send request"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: button })).toBeDisabled();
  }
  await page.context().close();
});
