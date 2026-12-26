import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/db/client";
import * as people from "@/features/people/service";
import { requestSignup } from "@/features/people/signup";
import { auth as betterAuth } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { app, auth, closePools, createCompany, owner, query, type Company } from "../helpers";

let c: Company;
beforeAll(async () => {
  c = await createCompany();
});
afterAll(closePools);

let n = 0;
const PASSWORD = "chosen-by-the-person";
const signup = (email: string, password = PASSWORD, ip = `10.7.0.${++n}`) => requestSignup({ name: "Nila New", email, phone: "123", password }, ip);
const signIn = async (email: string, password = PASSWORD) =>
  (await betterAuth().handler(new Request("http://localhost:3000/api/auth/sign-in/email", {
    method: "POST", body: JSON.stringify({ email, password }),
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000", "x-forwarded-for": `10.8.0.${++n}` },
  }))).status;
const request = async (email: string) => (await withUser(c.admin, people.listSignups)).find((r) => r.email === email);
const message = (promise: Promise<unknown>) => promise.then(() => "no error", (e) => userMessage(e));
const decision = () => ({ name: "Nila New", role: "employee" as const, teamId: c.teamA, managedTeamIds: [], joiningDate: "2026-01-01" });

describe("sign-up requests", () => {
  it("give no access until an admin approves, then work with the chosen password", async () => {
    await signup("Nila@example.test");
    expect(await signIn("nila@example.test")).toBe(401);
    expect((await owner.query("select 1 from profiles where email = 'nila@example.test'")).rowCount).toBe(0);
    const r = (await request("nila@example.test"))!;
    expect(Object.keys(r).sort()).toEqual(["createdAt", "email", "id", "name", "phone"]); // no password hash

    const { id } = await withUser(c.admin, (tx) => people.approveSignup(tx, r.id, decision()));
    expect(await signIn("nila@example.test")).toBe(200);
    expect((await owner.query("select role, team_id, must_change_password from profiles where user_id = $1", [id])).rows[0])
      .toEqual({ role: "employee", team_id: c.teamA, must_change_password: false });
    expect(await request("nila@example.test")).toBeUndefined();
    expect(await message(withUser(c.admin, (tx) => people.approveSignup(tx, r.id, decision())))).toBe("This request was already handled.");
  });

  it("can be rejected, which deletes them and is recorded", async () => {
    await signup("nope@example.test");
    const r = (await request("nope@example.test"))!;
    await withUser(c.admin, (tx) => people.rejectSignup(tx, r.id));
    expect(await request("nope@example.test")).toBeUndefined();
    expect(await signIn("nope@example.test")).toBe(401);
    const { rows } = await query(c.admin, "select actor_id, action, before from audit_log where entity_id = $1", [r.id]);
    expect(rows).toEqual([{ actor_id: c.admin, action: "reject", before: { name: "Nila New", email: "nope@example.test" } }]);
  });

  it("are visible to admins only, and only admins decide", async () => {
    await signup("secret@example.test");
    const r = (await request("secret@example.test"))!;
    for (const user of [c.managerA, c.alice]) {
      expect(await withUser(user, people.listSignups)).toEqual([]);
      expect(await message(withUser(user, (tx) => people.approveSignup(tx, r.id, decision())))).toBe("Only an admin can do this.");
      expect(await message(withUser(user, (tx) => people.rejectSignup(tx, r.id)))).toBe("Only an admin can do this.");
    }
    expect((await query(null, "select * from app.signup_requests()")).rowCount).toBe(0);
    await expect(app.query("select * from auth.signup_request")).rejects.toThrow(/permission denied/);
    await expect(auth.query("select password from auth.signup_request")).rejects.toThrow(/permission denied/);
    await expect(auth.query("delete from auth.signup_request")).rejects.toThrow(/permission denied/);
    expect(await request("secret@example.test")).toBeDefined();
  });

  it("cannot replace another request or an account, and do not reveal that either exists", async () => {
    await signup("first@example.test");
    await expect(signup("FIRST@example.test", "password-of-an-attacker")).resolves.toBeUndefined();
    const r = (await request("first@example.test"))!;
    await withUser(c.admin, (tx) => people.approveSignup(tx, r.id, decision()));
    expect(await signIn("first@example.test", "password-of-an-attacker")).toBe(401);
    expect(await signIn("first@example.test")).toBe(200);
    await expect(signup("first@example.test", "password-of-an-attacker")).resolves.toBeUndefined();
    expect(await request("first@example.test")).toBeUndefined();
  });

  it("are limited per address", async () => {
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await message(signup("same@example.test", PASSWORD, "10.7.9.9")));
    expect(results.slice(0, 20).every((m) => m === "no error")).toBe(true);
    expect(results[20]).toMatch(/Too many requests/);
  }, 30_000);
});
