import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/db/client";
import { profiles } from "@/db/schema";
import { app, closePools, createCompany, type Company } from "../helpers";

let c: Company;
beforeAll(async () => {
  c = await createCompany();
});
afterAll(closePools);

const visibleIds = (user: string) =>
  withUser(user, async (tx) => (await tx.select({ id: profiles.userId }).from(profiles)).map((r) => r.id));

describe("withUser", () => {
  it("keeps users apart when many requests share pooled connections", async () => {
    const users = Array.from({ length: 60 }, (_, i) => [c.alice, c.amir, c.bob][i % 3]!);
    const results = await Promise.all(users.map(visibleIds));
    results.forEach((ids, i) => expect(ids).toEqual([users[i]]));
  });

  it("leaves nothing behind on the connection after commit or rollback", async () => {
    const client = await app.connect();
    try {
      for (const end of ["commit", "rollback"]) {
        await client.query("begin");
        await client.query("select set_config('app.user_id', $1, true)", [c.admin]);
        await client.query(end);
        expect((await client.query("select 1 from profiles")).rowCount).toBe(0);
      }
    } finally {
      client.release();
    }
  });

  it("rolls back when the callback fails", async () => {
    await expect(
      withUser(c.alice, async (tx) => {
        await tx.update(profiles).set({ phone: "999" });
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    const [row] = await withUser(c.alice, (tx) => tx.select({ phone: profiles.phone }).from(profiles));
    expect(row?.phone).toBeNull();
  });

  it("rejects anything that is not a user ID", async () => {
    await expect(withUser("' or 1=1", (tx) => tx.execute(sql`select 1`))).rejects.toThrow();
  });
});
