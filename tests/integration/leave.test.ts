import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/db/client";
import * as leave from "@/features/leave/service";
import { userMessage } from "@/lib/errors";
import type { CurrentUser } from "@/lib/session";
import { closePools, createCompany, createUser, owner, query, workday, type Company } from "../helpers";

let c: Company;
const types: Record<string, string> = {};
beforeAll(async () => {
  c = await createCompany();
  for (const t of (await owner.query("select id, name from leave_types")).rows) types[t.name] = t.id;
});
afterAll(closePools);

const message = (promise: Promise<unknown>) => promise.then(() => "no error", (e) => userMessage(e));

async function apply(user: string, type: string, startDate: string, endDate = startDate, extra: Partial<leave.LeaveInput> = {}) {
  await withUser(user, (tx) => leave.applyForLeave(tx, user, { leaveTypeId: types[type]!, startDate, endDate, dayPart: "full", reason: "Trip", ...extra }));
  const { rows } = await owner.query("select id from leave_requests where user_id = $1 order by created_at desc limit 1", [user]);
  return rows[0]!.id as string;
}
const yearOf = async (date: string) => (await query(c.admin, "select app.leave_year_of($1) as y", [date])).rows[0]!.y as number;
async function balance(user: string, type: string, date: string) {
  const { rows } = await owner.query(
    "select sum(l.amount)::float as n from leave_accounts a join leave_ledger l on l.account_id = a.id where a.user_id = $1 and a.leave_type_id = $2 and a.leave_year = $3",
    [user, types[type], await yearOf(date)]);
  return rows[0]!.n as number;
}
/** Leaves exactly `days` in the account. */
async function setBalance(user: string, type: string, date: string, days: number) {
  await withUser(c.admin, async (tx) => leave.adjustBalance(tx, { userId: user, leaveTypeId: types[type]!, year: await yearOf(date), amount: 0.5, note: "Test" }));
  const now = await balance(user, type, date);
  if (now !== days) await withUser(c.admin, async (tx) => leave.adjustBalance(tx, { userId: user, leaveTypeId: types[type]!, year: await yearOf(date), amount: days - now, note: "Test" }));
}

describe("balances", () => {
  it("are debited on approval and restored on an approved cancellation", async () => {
    const id = await apply(c.alice, "Casual", workday(0), workday(2));
    const start = await balance(c.alice, "Casual", workday(0));
    await withUser(c.managerA, (tx) => leave.decideLeave(tx, id, "approved"));
    expect(await balance(c.alice, "Casual", workday(0))).toBe(start - 3);
    expect(await withUser(c.alice, (tx) => leave.cancelLeave(tx, c.alice, id))).toBe("requested");
    expect(await balance(c.alice, "Casual", workday(0))).toBe(start - 3);
    await withUser(c.managerA, (tx) => leave.decideCancellation(tx, id, true));
    expect(await balance(c.alice, "Casual", workday(0))).toBe(start);
  });

  it("count half days, and skip weekly offs and holidays", async () => {
    const half = await apply(c.alice, "Casual", workday(5), workday(5), { dayPart: "first_half" });
    const start = await balance(c.alice, "Casual", workday(5));
    await withUser(c.managerA, (tx) => leave.decideLeave(tx, half, "approved"));
    expect(await balance(c.alice, "Casual", workday(5))).toBe(start - 0.5);

    await owner.query("insert into holidays (date, name) values ($1, 'Test')", [workday(7)]);
    const daysIn = async (from: string, to: string) => (await withUser(c.alice, (tx) => leave.previewLeave(tx, c.alice, { leaveTypeId: types.Casual!, startDate: from, endDate: to, dayPart: "full" }))).days;
    expect(await daysIn(workday(6), workday(8))).toBe(2); // one holiday
    expect(await daysIn(workday(9), workday(10))).toBe(3); // Friday, Saturday, Monday
    expect(await message(apply(c.alice, "Casual", workday(7)))).toMatch(/weekly offs or holidays/);
    await owner.query("delete from holidays where date = $1", [workday(7)]);
  });

  it("two approvals at the same moment never overdraw", async () => {
    const user = await createUser("employee", c.teamA);
    const first = await apply(user, "Casual", workday(0), workday(2));
    const second = await apply(user, "Casual", workday(5), workday(7));
    await setBalance(user, "Casual", workday(0), 4);
    const results = await Promise.allSettled([first, second].map((id) => withUser(c.managerA, (tx) => leave.decideLeave(tx, id, "approved"))));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await balance(user, "Casual", workday(0))).toBe(1);
  });

  it("a request above the balance is refused, but loss of pay is not", async () => {
    const user = await createUser("employee", c.teamA);
    await setBalance(user, "Casual", workday(0), 1);
    expect(await message(apply(user, "Casual", workday(0), workday(1)))).toMatch(/Not enough Casual balance. Use Loss of pay/);
    const id = await apply(user, "Loss of pay", workday(0), workday(4));
    await withUser(c.managerA, (tx) => leave.decideLeave(tx, id, "approved"));
  });

  it("are pro-rated from the joining month and carried forward up to the limit", async () => {
    const user = await createUser("employee", c.teamA);
    const { rows } = await query(c.admin, "select app.today()::text as today");
    const year = await yearOf(rows[0]!.today);
    const entitlement = async (joined: string) => {
      await owner.query("update profiles set joining_date = $2 where user_id = $1", [user, joined]);
      return Number((await owner.query("select app.leave_entitlement($1, 12, $2) as n", [user, year])).rows[0]!.n);
    };
    expect(await entitlement(`${year - 1}-06-01`)).toBe(12);
    expect(await entitlement(`${year}-10-15`)).toBe(3);
    expect(await entitlement(`${year + 1}-01-01`)).toBe(0);

    // Last year ended with 40 days of earned leave and 5 of casual leave. In one transaction,
    // because users created by other test files open leave accounts for everyone.
    const setup = await owner.connect();
    await setup.query("begin");
    await setup.query("update profiles set joining_date = '2020-01-01' where user_id = $1", [user]);
    for (const [type, amount] of [["Earned", 40], ["Casual", 5]] as const) {
      await setup.query("delete from leave_ledger where account_id in (select id from leave_accounts where user_id = $1 and leave_type_id = $2)", [user, types[type]]);
      await setup.query("delete from leave_accounts where user_id = $1 and leave_type_id = $2", [user, types[type]]);
      const { rows: a } = await setup.query("insert into leave_accounts (user_id, leave_type_id, leave_year) values ($1, $2, $3) returning id", [user, types[type], year - 1]);
      await setup.query("insert into leave_ledger (account_id, kind, amount) values ($1, 'adjustment', $2)", [a[0]!.id, amount]);
    }
    await setup.query("commit");
    setup.release();
    for (let i = 0; i < 2; i++) await query(user, "select app.ensure_leave_accounts()"); // running twice credits once
    expect(await balance(user, "Earned", rows[0]!.today)).toBe(12 + 30);
    expect(await balance(user, "Casual", rows[0]!.today)).toBe(12);
  });
});

describe("rules", () => {
  it("notice and certificates", async () => {
    const { rows } = await query(c.admin, "select (app.today() + 3)::text as soon");
    expect(await message(apply(c.bob, "Earned", rows[0]!.soon))).toMatch(/7 day\(s\) of notice/);
    expect(await message(apply(c.bob, "Sick", workday(0), workday(2)))).toMatch(/medical certificate/);
    expect(await message(apply(c.bob, "Sick", workday(0), workday(2), { certificateUrl: "https://evil.test/x" }))).toMatch(/drive.google.com/);
    await apply(c.bob, "Sick", workday(0), workday(2), { certificateUrl: "https://drive.google.com/file/d/x" });
    await apply(c.bob, "Sick", workday(3), workday(4)); // two days need no certificate
  }, 20_000);

  it("who may decide", async () => {
    const id = await apply(c.amir, "Casual", workday(0));
    expect(await message(withUser(c.amir, (tx) => leave.decideLeave(tx, id, "approved")))).toMatch(/your own request/);
    expect(await message(withUser(c.managerB, (tx) => leave.decideLeave(tx, id, "approved")))).toBe("Request not found.");
    expect(await message(withUser(c.admin, (tx) => leave.decideLeave(tx, id, "approved")))).toMatch(/Use override and give a reason/);
    expect(await message(withUser(c.admin, (tx) => leave.overrideLeave(tx, id, "approved", " ")))).toMatch(/reason for the override/);
    await withUser(c.admin, (tx) => leave.overrideLeave(tx, id, "approved", "Manager is away"));

    const own = await apply(c.managerA, "Casual", workday(0));
    expect(await message(withUser(c.managerB, (tx) => leave.decideLeave(tx, own, "approved")))).toBe("Request not found.");
    await withUser(c.admin, (tx) => leave.decideLeave(tx, own, "approved"));
  });

  it("a manager can still handle the cancellation of leave an admin approved", async () => {
    const { rows } = await owner.query("select id from leave_requests where user_id = $1 and status = 'approved'", [c.amir]);
    const id = rows[0]!.id as string;
    await withUser(c.amir, (tx) => leave.cancelLeave(tx, c.amir, id));
    await withUser(c.managerA, (tx) => leave.decideCancellation(tx, id, false));
    await withUser(c.amir, (tx) => leave.cancelLeave(tx, c.amir, id));
    await withUser(c.managerA, (tx) => leave.decideCancellation(tx, id, true));
  });

  it("managers are warned when teammates are away", async () => {
    await apply(c.alice, "Casual", workday(12));
    await apply(c.amir, "Casual", workday(12));
    const list = await withUser(c.managerA, (tx) => leave.leaveToDecide(tx, { id: c.managerA } as CurrentUser));
    expect(list.find((l) => l.request.userId === c.alice)!.overlaps).toHaveLength(1);
    expect(list.every((l) => l.request.userId !== c.bob)).toBe(true);
  });

  it("only an admin adjusts balances, and the adjustment is audited", async () => {
    const year = await yearOf(workday(0));
    const input = { userId: c.alice, leaveTypeId: types.Casual!, year, amount: 1, note: "Bonus" };
    for (const user of [c.alice, c.managerA]) expect(await message(withUser(user, (tx) => leave.adjustBalance(tx, input)))).toBe("Only an admin can do this.");
    await withUser(c.admin, (tx) => leave.adjustBalance(tx, input));
    const { rows } = await query(c.admin, "select actor_id from audit_log where entity = 'leave_ledger' and after ->> 'note' = 'Bonus'");
    expect(rows[0]!.actor_id).toBe(c.admin);
  });
});

describe("who decided", () => {
  it("is shown to the employee, their manager and admins, and balances only to them", async () => {
    const own = await createCompany();
    const id = await apply(own.alice, "Casual", workday(6));
    await withUser(own.managerA, (tx) => leave.decideLeave(tx, id, "approved", "Enjoy"));
    await owner.query("update profiles set name = 'Meera' where user_id = $1", [own.managerA]);
    for (const viewer of [own.alice, own.managerA, own.admin]) {
      const [found] = await withUser(viewer, (tx) => leave.listLeave(tx, { userId: own.alice }));
      expect(found).toMatchObject({ decidedBy: "Meera", request: { decisionNote: "Enjoy", decidedAt: expect.any(Date) } });
    }
    for (const viewer of [own.amir, own.managerB]) {
      expect((await query(viewer, "select app.leave_decider($1) as name", [id])).rows[0]!.name).toBeNull();
    }
    const year = await yearOf(workday(6));
    const people = async (viewer: string) => (await withUser(viewer, (tx) => leave.allBalances(tx, year))).people.map((p) => p.id).sort();
    expect(await people(own.managerA)).toEqual([own.managerA, own.alice, own.amir].sort());
    expect(await people(own.alice)).toEqual([own.alice]);
  });
});
