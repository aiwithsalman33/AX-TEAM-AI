import { mkdirSync } from "node:fs";
import { type Page, test } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";
import { url } from "./database";
import { addDemoData, DEMO_PASSWORD } from "./demo-data";

/** Makes the pictures of the guide: npm run guide:screenshots */
const OUT = "public/guide";

test("take the pictures of the guide", async ({ browser }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  const db = new Client({ connectionString: url("app_migrator") });
  await db.connect();
  const { login, portal } = await addDemoData(db);
  await db.end();

  const extra = process.env.SCREENSHOTS; // for a visual check of every page in both themes and on a phone
  const open = async (name: string, options = {}) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light", ...options })).newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill(`${name}@example.test`);
    await page.getByLabel("Password").fill(DEMO_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/(admin|manager|employee)$/);
    return page;
  };
  const settle = async (page: Page, path: string) => {
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(400); // buttons fade in once the page is ready
  };
  const shoot = async (page: Page, path: string, name: string) => {
    await settle(page, path);
    await sharp(await page.screenshot()).webp({ quality: 82 }).toFile(`${OUT}/${name}.webp`);
  };

  const people = { asha: "admin", kavya: "manager", arjun: "employee" } as const;
  const shots = {
    arjun: [["/employee", "employee-today"], ["/employee/tasks", "employee-tasks"], [`/employee/tasks/${login}`, "employee-task"], ["/employee/leave", "employee-leave"], ["/settings", "settings"]],
    kavya: [["/manager", "manager-dashboard"], ["/manager/team", "manager-team"], ["/manager/tasks", "manager-tasks"], [`/manager/projects/${portal}`, "manager-project"], ["/manager/leave", "manager-leave"], ["/manager/reports?kind=time", "manager-reports"]],
    asha: [["/admin", "admin-dashboard"], ["/admin/organisation", "admin-organisation"], ["/admin/users", "admin-users"]],
  } as const;
  const more = {
    arjun: ["/employee", "/employee/projects", `/employee/projects/${portal}`, "/employee/tasks", "/employee/attendance", `/employee/tasks/${login}`, "/employee/leave", "/guide", "/settings"],
    kavya: ["/manager", "/manager/team", "/manager/projects", `/manager/projects/${portal}`, "/manager/tasks", "/manager/tasks?view=list", "/manager/tasks?view=backlog", `/manager/tasks/${login}`, "/manager/leave", "/manager/attendance", "/manager/my-work", "/manager/reports"],
    asha: ["/admin", "/admin/tasks", "/admin/organisation", "/admin/organisation?view=managers", "/admin/users", "/admin/attendance", "/admin/settings", "/admin/audit", "/admin/leave"],
  } as const;
  await Promise.all((["arjun", "kavya", "asha"] as const).map(async (who) => {
    const page = await open(who);
    for (const [path, name] of shots[who]) await shoot(page, path, name);
    await page.context().close();
    if (!extra) return;
    for (const [mode, options] of Object.entries({ light: {}, dark: { colorScheme: "dark" }, phone: { viewport: { width: 390, height: 844 }, isMobile: true } })) {
      const view = await open(who, options);
      for (const path of more[who]) {
        await settle(view, path);
        await view.screenshot({ path: `${extra}/${mode}-${people[who]}${path.replaceAll(/[/?=]/g, "-").replaceAll(/-[0-9a-f]{8}-[0-9a-f-]+/g, "-id")}.png`, fullPage: true });
      }
      if (mode !== "dark") {
        await view.goto(`/${people[who]}?tour=1`);
        await view.getByRole("dialog", { name: "Tour" }).waitFor();
        await view.getByRole("button", { name: "Next" }).click();
        await view.waitForTimeout(400);
        await view.screenshot({ path: `${extra}/${mode}-${people[who]}-tour.png` });
      }
      await view.context().close();
    }
  }));
});
