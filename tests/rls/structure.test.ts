import { afterAll, describe, expect, it } from "vitest";
import { app, auth, backup, closePools, owner } from "../helpers";

afterAll(closePools);

describe("every table, including ones added later", () => {
  it("has row-level security enabled and forced", async () => {
    const { rows } = await owner.query(`
      select c.oid::regclass::text as name from pg_class c
      where c.relkind in ('r', 'p') and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace)
        and not (c.relrowsecurity and c.relforcerowsecurity)`);
    expect(rows).toEqual([]);
  });

  it("has a separate policy for select, insert, update and delete", async () => {
    const { rows } = await owner.query(`
      select c.oid::regclass::text as name, cmd from pg_class c
      cross join unnest('{r,a,w,d}'::"char"[]) as cmd
      where c.relkind in ('r', 'p') and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace)
        and not exists (
          select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd = cmd
            and p.polroles @> array[(select oid from pg_roles
              where rolname = case when c.relnamespace = 'auth'::regnamespace then 'app_auth' else 'app_user' end)])`);
    expect(rows).toEqual([]);
  });

  it("has no policy that covers all commands or all roles", async () => {
    const { rows } = await owner.query(`select polname from pg_policy where polcmd = '*' or polroles = '{0}'`);
    expect(rows).toEqual([]);
  });
});

describe("database roles", () => {
  it("run the app without superuser, ownership or BYPASSRLS", async () => {
    const { rows } = await owner.query(`
      select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb,
        (select count(*)::int from pg_class c where c.relowner = r.oid) as owned,
        (select count(*)::int from pg_auth_members m where m.member = r.oid) as memberships
      from pg_roles r where rolname in ('app_user', 'app_auth', 'app_definer') order by 1`);
    const safe = { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, owned: 0, memberships: 0 };
    expect(rows).toEqual(["app_auth", "app_definer", "app_user"].map((rolname) => ({ rolname, ...safe })));
  });

  it("no security-definer function runs as a role that bypasses row-level security", async () => {
    const { rows } = await owner.query(`
      select p.proname from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.prosecdef and p.pronamespace = 'app'::regnamespace
        and (r.rolname <> 'app_definer' or p.proconfig is null)`);
    expect(rows).toEqual([]);
  });

  it("app_user cannot reach password hashes or sessions", async () => {
    await expect(app.query("select * from auth.account")).rejects.toThrow(/permission denied/);
    await expect(app.query("select * from auth.session")).rejects.toThrow(/permission denied/);
  });

  it("app_user cannot switch row-level security off or change role", async () => {
    await expect(app.query("alter table tasks disable row level security")).rejects.toThrow(/must be owner/);
    await expect(app.query("set role app_definer")).rejects.toThrow(/permission denied/);
  });

  it("app_auth cannot reach business data or change a role", async () => {
    await expect(auth.query("select * from tasks")).rejects.toThrow(/permission denied/);
    await expect(auth.query("select phone from profiles")).rejects.toThrow(/permission denied/);
    await expect(auth.query("update profiles set role = 'admin'")).rejects.toThrow(/permission denied/);
    await expect(auth.query(`delete from auth."user"`)).rejects.toThrow(/permission denied/);
  });

  it("app_backup reads everything and writes nothing", async () => {
    const { rows } = await backup.query("select count(*)::int as n from leave_types");
    expect(rows[0]!.n).toBe(4);
    await expect(backup.query("delete from leave_types")).rejects.toThrow(/permission denied/);
  });
});
