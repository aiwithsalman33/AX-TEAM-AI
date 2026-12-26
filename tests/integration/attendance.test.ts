import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/db/client";
import * as attendance from "@/features/attendance/service";
import { userMessage } from "@/lib/errors";
import { closePools, createCompany, createUser, insertId, owner, query, type Company } from "../helpers";

let c: Company;
beforeAll(async () => {
  c = await createCompany();
});
afterAll(closePools);

const at = (value: string) => new Date(`${value}:00+05:30`);
const past = (user: string, checkIn: string, checkOut: string | null) =>
  insertId("insert into work_sessions (user_id, work_date, check_in_at, check_out_at) values ($1, $2, $3, $4)", [user, checkIn.slice(0, 10), at(checkIn), checkOut && at(checkOut)]);
const message = (promise: Promise<unknown>) => promise.then(() => "no error", (e) => userMessage(e));

describe("check in, break, resume, check out", () => {
  it("follows the whole day, and a double click changes nothing", async () => {
    const me = c.alice;
    const clicks = await Promise.allSettled([1, 2, 3].map(() => withUser(me, (tx) => attendance.checkIn(tx, me))));
    expect(clicks.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await message(withUser(me, (tx) => attendance.checkIn(tx, me)))).toBe("You are already checked in.");
    await withUser(me, (tx) => attendance.startBreak(tx, me));
    expect((await withUser(me, (tx) => attendance.liveBoard(tx))).board[0]).toMatchObject({ status: "on_break" });
    await withUser(me, (tx) => attendance.resumeWork(tx, me));
    expect(await message(withUser(me, (tx) => attendance.resumeWork(tx, me)))).toBe("You are not on a break.");
    await withUser(me, (tx) => attendance.startBreak(tx, me));
    await withUser(me, (tx) => attendance.checkOut(tx, me));
    const { rows } = await owner.query("select w.check_out_at, b.end_at from work_sessions w join breaks b on b.session_id = w.id where w.user_id = $1 order by b.start_at desc limit 1", [me]);
    expect(rows[0]!.end_at).toEqual(rows[0]!.check_out_at);
    expect(await message(withUser(me, (tx) => attendance.checkOut(tx, me)))).toBe("You are not checked in.");
  });
});

describe("forgotten check-out", () => {
  it("is flagged after the limit, invents no time, and lets the employee check in again", async () => {
    const me = await createUser("employee", c.teamA);
    const id = await insertId("insert into work_sessions (user_id, work_date, check_in_at) values ($1, current_date - 1, now() - interval '14 hours 1 minute')", [me]);
    await withUser(me, (tx) => attendance.checkIn(tx, me));
    const { rows } = await owner.query("select check_out_at, flagged_at from work_sessions where id = $1", [id]);
    expect(rows[0]!.check_out_at).toBeNull();
    expect(rows[0]!.flagged_at).not.toBeNull();
  });
});

describe("corrections", () => {
  it("apply only on approval, keep the old values and close the flag", async () => {
    const me = c.amir;
    const id = await past(me, "2026-02-10T09:30", null);
    await owner.query("update work_sessions set flagged_at = now() where id = $1", [id]);
    const times = { checkInAt: at("2026-02-10T09:30"), checkOutAt: at("2026-02-10T18:30"), breaks: [{ startAt: at("2026-02-10T13:00"), endAt: at("2026-02-10T14:00") }] };
    await withUser(me, (tx) => attendance.requestCorrection(tx, me, id, times, "Forgot"));
    const [pending] = await withUser(c.managerA, (tx) => attendance.corrections(tx, { userId: me, pendingOnly: true }));
    expect(pending!.session!.checkOutAt).toBeNull();
    expect(await message(withUser(c.managerB, (tx) => attendance.decideCorrection(tx, pending!.request.id, "approved")))).toBe("Request not found.");
    await withUser(c.managerA, (tx) => attendance.decideCorrection(tx, pending!.request.id, "approved"));

    const [day] = await withUser(me, (tx) => attendance.attendanceDays(tx, "2026-02-10", "2026-02-10", { userId: me }));
    expect(day).toMatchObject({ kind: "present", workedMs: 8 * 3_600_000, breakMs: 3_600_000, late: false });
    const { rows } = await query(me, "select old_value, new_value, changed_by, reason from attendance_changes where session_id = $1", [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ changed_by: c.managerA, reason: "Forgot", old_value: { checkOutAt: null, breaks: [] } });
    expect(rows[0]!.new_value.breaks).toHaveLength(1);
  });

  it("reject impossible times", async () => {
    const me = c.amir;
    await past(me, "2026-02-11T09:00", "2026-02-11T12:00");
    const send = (checkIn: string, checkOut: string, breaks: [string, string][] = []) =>
      message(withUser(me, (tx) => attendance.requestCorrection(tx, me, null, { checkInAt: at(checkIn), checkOutAt: at(checkOut), breaks: breaks.map(([s, e]) => ({ startAt: at(s), endAt: at(e) })) }, "x")));
    expect(await send("2026-02-11T11:00", "2026-02-11T15:00")).toMatch(/overlap another session/);
    expect(await send("2026-02-12T11:00", "2026-02-12T10:00")).toMatch(/after check-in/);
    expect(await send("2099-02-12T11:00", "2099-02-12T12:00")).toMatch(/future/);
    expect(await send("2026-02-12T09:00", "2026-02-12T12:00", [["2026-02-12T08:00", "2026-02-12T09:30"]])).toMatch(/Breaks must be inside/);
    expect(await send("2026-02-12T09:00", "2026-02-12T12:00")).toBe("no error");
  });

  it("an admin can add a missing session; managers and employees cannot call that function", async () => {
    const times = { checkInAt: at("2026-02-17T22:00"), checkOutAt: at("2026-02-18T02:00"), breaks: [] };
    for (const user of [c.managerA, c.alice]) {
      expect(await message(withUser(user, (tx) => attendance.adminCorrect(tx, c.alice, null, times, "x")))).toBe("Only an admin can do this.");
    }
    await withUser(c.admin, (tx) => attendance.adminCorrect(tx, c.alice, null, times, "Paper record"));
    const days = await withUser(c.alice, (tx) => attendance.attendanceDays(tx, "2026-02-17", "2026-02-18", { userId: c.alice }));
    expect(days.map((d) => [d.date, d.kind, d.workedMs])).toEqual([["2026-02-17", "present", 4 * 3_600_000], ["2026-02-18", "absent", 0]]);
  });
});

describe("absence", () => {
  it("is not counted before the account existed", async () => {
    const me = await createUser("employee", c.teamA);
    await owner.query("update profiles set created_at = '2026-03-04T06:00Z' where user_id = $1", [me]);
    const days = await withUser(me, (tx) => attendance.attendanceDays(tx, "2026-03-01", "2026-03-05"));
    expect(days.map((d) => [d.date, d.kind])).toEqual([["2026-03-04", "absent"], ["2026-03-05", "absent"]]);
  });
});

describe("live board", () => {
  it("shows managers only their team, and leave instead of absence", async () => {
    const { today } = await withUser(c.admin, attendance.clock);
    const casual = (await owner.query("select id from leave_types where name = 'Casual'")).rows[0]!.id;
    await owner.query("insert into leave_requests (user_id, leave_type_id, start_date, end_date, reason, status) values ($1, $2, $3, $3, 'x', 'approved')", [c.bob, casual, today]);
    const { board } = await withUser(c.managerB, (tx) => attendance.liveBoard(tx));
    expect(board.map((r) => [r.id, r.status])).toEqual([[c.managerB, "not_checked_in"], [c.bob, "on_leave"]]); // the manager is first
    const [day] = await withUser(c.bob, (tx) => attendance.attendanceDays(tx, today, today));
    expect(day!.kind).not.toBe("absent");
  });
});

describe("managers", () => {
  it("check in and out, and appear on the admin's board with their teams", async () => {
    const own = await createCompany();
    const me = own.managerA;
    const state = () => withUser(me, (tx) => attendance.workState(tx, me));
    expect((await state()).checkedInAt).toBeNull();
    await withUser(me, (tx) => attendance.checkIn(tx, me));
    expect(await state()).toMatchObject({ checkedInAt: expect.stringMatching(/\d/), remind: false });
    const row = async (viewer: string) => (await withUser(viewer, (tx) => attendance.liveBoard(tx))).board.find((r) => r.id === me);
    expect(await row(own.admin)).toMatchObject({ status: "working", role: "manager", team: "Team A" });
    expect(await row(own.managerB)).toBeUndefined();
    await withUser(me, (tx) => attendance.checkOut(tx, me));
    expect(await row(own.admin)).toMatchObject({ status: "checked_out", checkOutAt: expect.any(Date) });
    const ids = async (filter: attendance.PeopleFilter) => (await withUser(own.admin, (tx) => attendance.staff(tx, filter))).map((p) => p.id).sort();
    const team = [own.managerA, own.alice, own.amir].sort();
    expect(await ids({ teamId: own.teamA })).toEqual(team);
    expect(await ids({ departmentId: own.deptA })).toEqual(team);
  });

  it("need an admin for their own corrections", async () => {
    const own = await createCompany();
    const times = { checkInAt: new Date("2026-02-10T04:00Z"), checkOutAt: new Date("2026-02-10T12:00Z"), breaks: [] };
    await withUser(own.managerA, (tx) => attendance.requestCorrection(tx, own.managerA, null, times, "Forgot"));
    const pending = (viewer: string, exceptUserId?: string) => withUser(viewer, (tx) => attendance.corrections(tx, { userId: own.managerA, pendingOnly: true, exceptUserId }));
    expect(await pending(own.managerA, own.managerA)).toEqual([]);
    expect(await pending(own.managerB)).toEqual([]);
    const id = (await pending(own.admin))[0]!.request.id;
    await expect(withUser(own.managerA, (tx) => attendance.decideCorrection(tx, id, "approved"))).rejects.toThrow();
    await withUser(own.admin, (tx) => attendance.decideCorrection(tx, id, "approved"));
    expect(await withUser(own.managerA, (tx) => attendance.sessionsBetween(tx, "2026-02-10", "2026-02-10", own.managerA))).toHaveLength(1);
  });
});
