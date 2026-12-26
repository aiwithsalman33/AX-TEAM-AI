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
}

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
  await expect(page.getByRole("cell", { name: "Media" })).toBeVisible();
  for (const team of ["Video", "Design"]) {
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Name").fill(team);
    await page.getByLabel("Department").selectOption({ label: "Media" });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("cell", { name: team, exact: true })).toBeVisible();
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
  await expect(page.getByText("Not checked in", { exact: true })).toBeVisible(); // signing in does not check in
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

  const asked = new Promise<string>((resolve) => page.once("dialog", (d) => { resolve(d.message()); void d.dismiss(); }));
  await page.getByRole("button", { name: "Sign out" }).click();
  expect(await asked).toContain("still checked in");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("manager assigns a video edit, which needs a Drive link", async ({ browser }) => {
  const page = await open(browser, "manager");
  await firstSignIn(page, people.manager.email, people.manager.temporary);
  const row = page.getByRole("row", { name: /Priya Editor/ });
  await expect(row.getByText("Working", { exact: true })).toBeVisible();
  await expect(page.getByText("Omar Other")).toHaveCount(0);
  await page.goto("/manager/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  await page.getByLabel("Title").fill("Edit the launch reel");
  await page.getByLabel("Assignee").selectOption({ label: "Priya Editor" });
  await page.getByLabel("Type").selectOption("video_edit");
  await page.getByLabel("Due date").fill("2026-01-05");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Overdue", { exact: true })).toBeVisible();

  const priya = pages.priya!;
  await priya.goto("/employee/tasks");
  await priya.getByRole("button", { name: "Start" }).click();
  await priya.getByRole("button", { name: "Mark completed" }).click();
  await expect(priya.getByRole("alert").filter({ hasText: "needs a Drive link" })).toBeVisible();
  await priya.getByRole("link", { name: "Edit the launch reel" }).click();
  await priya.getByLabel("Drive link").fill("https://example.com/video");
  await priya.getByRole("button", { name: "Add link" }).click();
  await expect(priya.getByText("Only https links on drive.google.com are accepted.")).toBeVisible();
  await priya.getByLabel("Drive link").fill("https://drive.google.com/file/d/abc/view");
  await priya.getByRole("button", { name: "Add link" }).click();
  await expect(priya.getByRole("link", { name: /drive.google.com/ })).toBeVisible();
  await priya.getByLabel("Comment").fill("Ready for review");
  await priya.getByRole("button", { name: "Add comment" }).click();
  await expect(priya.getByText("Ready for review")).toBeVisible();
  await priya.getByRole("button", { name: "Mark completed" }).click();
  await expect(priya.getByRole("button", { name: "Mark completed" })).toHaveCount(0);
  await expect(priya.getByRole("button", { name: "Reopen" })).toHaveCount(0);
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
  await expect(priya.getByRole("cell", { name: "Pending" })).toBeVisible();

  const manager = pages.manager!;
  await manager.goto("/manager/leave");
  await manager.getByRole("button", { name: "Approve" }).click();
  await expect(manager.getByText("No requests are waiting.")).toBeVisible();
  await priya.reload();
  await expect(priya.getByRole("cell", { name: "Approved" })).toBeVisible();
  const { rows } = await db.query("select sum(amount)::float as n from leave_ledger where kind = 'leave_debit'");
  expect(rows[0].n).toBe(-1);
});

test("nobody reaches other people's data by calling the server directly", async ({ browser, request }) => {
  const omar = await open(browser, "omar");
  await firstSignIn(omar, people.omar.email, people.omar.temporary);
  for (const path of ["/admin", "/admin/users", "/manager", "/admin/audit"]) {
    await omar.goto(path);
    await expect(omar).toHaveURL(/\/employee$/);
  }
  const { rows } = await db.query("select id from tasks limit 1");
  await omar.goto(`/employee/tasks/${rows[0].id}`);
  await expect(omar.getByText("Page not found")).toBeVisible();

  expect((await request.get("/api/reports/attendance")).status()).toBe(401);
  for (const kind of ["attendance", "tasks", "leave"]) {
    const response = await omar.request.get(`/api/reports/${kind}`);
    expect(response.status()).toBe(200);
    expect(await response.text()).not.toMatch(/Priya|launch reel/);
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
  await expect(admin.getByRole("cell", { name: "Finance" })).toBeVisible();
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
  await admin.getByLabel("Team").selectOption({ index: 1 });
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
});

test("a forgotten password is reset by email", async ({ browser }) => {
  const admin = pages.admin!;
  await admin.goto("/admin/settings");
  await admin.getByRole("button", { name: "Send test email" }).click();
  await expect.poll(() => smtp.messages.some((m) => m.includes("Subject: Test email"))).toBe(true);

  const page = await open(browser, "forgetful");
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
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
  await expect(admin.getByRole("row", { name: /Omar Other/ }).getByText("Deactivated")).toBeVisible();
  await pages.omar!.goto("/employee");
  await expect(pages.omar!).toHaveURL(/login/);
});

test("every page opens for its role without errors", async () => {
  const routes = {
    admin: ["", "/organisation", "/users", "/attendance", "/leave", "/tasks", "/reports", "/reports?kind=tasks", "/reports?kind=leave", "/settings", "/audit"],
    manager: ["", "/attendance", "/leave", "/tasks", "/reports"],
    priya: ["", "/attendance", "/leave", "/tasks", "/reports"],
  };
  for (const [who, paths] of Object.entries(routes)) {
    const page = pages[who]!;
    for (const path of paths) {
      const response = await page.goto(`/${who === "priya" ? "employee" : who}${path}`);
      expect(response!.status(), path).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page.getByText("could not be loaded")).toHaveCount(0);
      if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${who}${path.replaceAll(/[/?=]/g, "-")}.png`, fullPage: true });
    }
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  }
  const headers = (await pages.admin!.request.get("/login")).headers();
  expect(headers["content-security-policy"]).toContain("'nonce-");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(problems).toEqual([]);
});
