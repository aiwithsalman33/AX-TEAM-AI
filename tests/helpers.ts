import { randomUUID } from "node:crypto";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

const pool = (role: string, max = 5) =>
  new Pool({ connectionString: `postgres://${role}:test@127.0.0.1:5434/app`, max });

export const owner = pool("app_migrator");
export const app = pool("app_user");
export const auth = pool("app_auth");
export const backup = pool("app_backup");

export const closePools = () => {
  // The pools that the app opened for itself, if the test used its code.
  const own = globalThis as unknown as Partial<Record<"appDb" | "authDb", { $client: Pool }>>;
  return Promise.all([owner, app, auth, backup, own.appDb?.$client, own.authDb?.$client].map((p) => p?.end()));
};

/** Runs as app_user with the given user set, then commits. */
export async function as<T>(userId: string | null, run: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await app.connect();
  try {
    await client.query("begin");
    if (userId) await client.query("select set_config('app.user_id', $1, true)", [userId]);
    const result = await run(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export const query = <R extends QueryResultRow = QueryResultRow>(userId: string | null, text: string, values: unknown[] = []) =>
  as(userId, (c) => c.query<R>(text, values));

type Role = "admin" | "manager" | "employee";

export async function createUser(role: Role, teamId: string | null = null): Promise<string> {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await owner.query(`insert into auth."user" (id, name, email) values ($1, $2, $3)`, [id, role, email]);
  await owner.query(
    `insert into profiles (user_id, role, team_id, name, email, joining_date, created_at) values ($1, $2, $3, $4, $5, '2026-01-01', '2026-01-01')`,
    [id, role, teamId, role, email],
  );
  return id;
}

export async function insertId(text: string, values: unknown[]): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(`${text} returning id`, values);
  return rows[0]!.id;
}

/** Two departments with one team each, a manager per team, and three employees. */
export async function createCompany() {
  const suffix = randomUUID().slice(0, 8);
  const deptA = await insertId("insert into departments (name) values ($1)", [`Dept A ${suffix}`]);
  const deptB = await insertId("insert into departments (name) values ($1)", [`Dept B ${suffix}`]);
  const teamA = await insertId("insert into teams (department_id, name) values ($1, 'Team A')", [deptA]);
  const teamB = await insertId("insert into teams (department_id, name) values ($1, 'Team B')", [deptB]);
  const admin = await createUser("admin");
  const managerA = await createUser("manager");
  const managerB = await createUser("manager");
  await owner.query("insert into team_managers (team_id, manager_id) values ($1, $2), ($3, $4)", [teamA, managerA, teamB, managerB]);
  const alice = await createUser("employee", teamA);
  const amir = await createUser("employee", teamA);
  const bob = await createUser("employee", teamB);
  return { deptA, deptB, teamA, teamB, admin, managerA, managerB, alice, amir, bob };
}

export type Company = Awaited<ReturnType<typeof createCompany>>;

/** A Monday-to-Friday date at least two weeks ahead; n counts workdays from there. */
export function workday(n: number): string {
  const monday = new Date(Date.now() + 14 * 86_400_000);
  monday.setUTCDate(monday.getUTCDate() + ((8 - (monday.getUTCDay() || 7)) % 7));
  monday.setUTCDate(monday.getUTCDate() + Math.floor(n / 5) * 7 + (n % 5));
  return monday.toISOString().slice(0, 10);
}
