import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { withUser } from "@/db/client";
import * as people from "@/features/people/service";
import { auth } from "@/lib/auth";
import { closePools, createCompany, owner, type Company } from "../helpers";
import { startSmtp } from "../smtp";

let c: Company;
let smtp: Awaited<ReturnType<typeof startSmtp>>;
beforeAll(async () => {
  smtp = await startSmtp();
  // Set before the first call to auth(), which reads them once.
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_FROM: "Team <no-reply@example.test>" });
  c = await createCompany();
});
afterAll(async () => {
  smtp.close();
  await closePools();
});

let n = 0;
const http = (path: string, body: unknown) =>
  auth().handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000", "x-forwarded-for": `10.5.0.${++n}` },
  }));
const newUser = (email: string) =>
  withUser(c.admin, (tx) => people.createUser(tx, { name: "Reset Me", email, role: "employee", teamId: c.teamA, managedTeamIds: [], joiningDate: "2026-01-01" }));
const mailTo = (email: string) => vi.waitFor(() => {
  const found = smtp.messages.filter((m) => m.includes(`To: ${email}`)).at(-1);
  if (!found) throw new Error("No email yet");
  return found;
}, 5000);
const tokenIn = (mail: string) => /http:\/\/localhost:3000\/reset-password\?token=(\w+)/.exec(mail)![1]!;

describe("password reset by email", () => {
  it("changes the password once, ends sessions and stores no usable token", async () => {
    const { id, password } = await newUser("forgot@example.test");
    const signedIn = await http("/sign-in/email", { email: "forgot@example.test", password });
    const cookie = signedIn.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    expect((await http("/request-password-reset", { email: "forgot@example.test" })).status).toBe(200);
    const token = tokenIn(await mailTo("forgot@example.test"));
    expect((await owner.query("select 1 from auth.verification where identifier like '%' || $1 || '%'", [token])).rowCount).toBe(0);

    expect((await http("/reset-password", { token, newPassword: "short" })).status).toBe(400);
    expect((await http("/reset-password", { token, newPassword: "my-new-password" })).status).toBe(200);
    expect((await http("/reset-password", { token, newPassword: "another-password" })).status).toBe(400);
    expect(await auth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    expect((await http("/sign-in/email", { email: "forgot@example.test", password })).status).toBe(401);
    expect((await http("/sign-in/email", { email: "forgot@example.test", password: "my-new-password" })).status).toBe(200);
    expect((await owner.query("select must_change_password from profiles where user_id = $1", [id])).rows[0]!.must_change_password).toBe(false);
  });

  it("answers the same for unknown addresses, and mails neither them nor deactivated users", async () => {
    const { id } = await newUser("gone@example.test");
    await withUser(c.admin, (tx) => people.setActive(tx, id, false));
    await newUser("known@example.test");
    const answers = [];
    for (const email of ["nobody@example.test", "gone@example.test", "known@example.test"]) {
      const response = await http("/request-password-reset", { email });
      answers.push(`${response.status} ${await response.text()}`);
    }
    expect(new Set(answers).size).toBe(1);
    await mailTo("known@example.test"); // sent last, so the others would have arrived
    expect(smtp.messages.some((m) => /To: (nobody|gone)@/.test(m))).toBe(false);
  });

  it("limits emails to one address", async () => {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await http("/request-password-reset", { email: "flood@example.test" })).status);
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});
