import { randomInt } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { auditLog, departments, profiles, teamManagers, teams } from "@/db/schema";
import type { Role } from "@/lib/session";
import { UserError } from "@/lib/errors";

/** Easy to read out: no 0/O or 1/l/I. */
function temporaryPassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 14 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

export type UserInput = {
  name: string; role: Role; teamId?: string; managedTeamIds: string[]; phone?: string; joiningDate: string; email: string;
};

async function setManagedTeams(tx: Tx, managerId: string, role: Role, teamIds: string[]) {
  if (role !== "manager") return; // the database removes old rows on a role change
  const existing = (await tx.select({ id: teamManagers.teamId }).from(teamManagers).where(eq(teamManagers.managerId, managerId))).map((r) => r.id);
  const removed = existing.filter((id) => !teamIds.includes(id));
  const added = teamIds.filter((id) => !existing.includes(id));
  if (removed.length) await tx.delete(teamManagers).where(and(eq(teamManagers.managerId, managerId), inArray(teamManagers.teamId, removed)));
  if (added.length) await tx.insert(teamManagers).values(added.map((teamId) => ({ teamId, managerId })));
}

const teamFor = (input: Pick<UserInput, "role" | "teamId">) => {
  if (input.role === "employee" && !input.teamId) throw new UserError("Choose a team for this employee.");
  return input.role === "employee" ? input.teamId! : null;
};

/** Uses the given password or makes one up. Either way it must be changed at the first sign-in. */
export async function createUser(tx: Tx, input: UserInput & { password?: string }) {
  const password = input.password ?? temporaryPassword();
  const teamId = teamFor(input);
  const { rows } = await tx.execute<{ id: string }>(sql`select app.create_user(
    ${input.name}, ${input.email}, ${await hashPassword(password)}, ${input.role}::public.user_role,
    ${teamId}::uuid, ${input.phone ?? null}, ${input.joiningDate}::date) as id`);
  const id = rows[0]!.id;
  await setManagedTeams(tx, id, input.role, input.managedTeamIds);
  return { id, password };
}

/** For a manager. The database only accepts their own teams, and always makes an employee. */
export async function inviteMember(tx: Tx, input: Pick<UserInput, "name" | "email" | "phone" | "joiningDate"> & { teamId: string }) {
  const password = temporaryPassword();
  const { rows } = await tx.execute<{ id: string }>(sql`select app.invite_member(
    ${input.name}, ${input.email}, ${await hashPassword(password)}, ${input.teamId}::uuid, ${input.phone ?? null}, ${input.joiningDate}::date) as id`);
  return { id: rows[0]!.id, password };
}

export async function updateUser(tx: Tx, id: string, input: UserInput) {
  const [before] = await tx.select().from(profiles).where(eq(profiles.userId, id));
  if (!before) throw new UserError("User not found.");
  await tx.update(profiles).set({
    name: input.name, role: input.role, teamId: teamFor(input), phone: input.phone ?? null, joiningDate: input.joiningDate,
  }).where(eq(profiles.userId, id));
  if (before.email !== input.email.toLowerCase()) await tx.execute(sql`select app.change_email(${id}::uuid, ${input.email})`);
  await setManagedTeams(tx, id, input.role, input.managedTeamIds);
}

export async function resetPassword(tx: Tx, id: string, password = temporaryPassword()) {
  await tx.execute(sql`select app.reset_password(${id}::uuid, ${await hashPassword(password)})`);
  return password;
}

/** Deactivating ends every session of the user at once, through a database trigger. */
export async function setActive(tx: Tx, id: string, active: boolean) {
  const updated = await tx.update(profiles).set({ deactivatedAt: active ? null : sql`now()` }).where(eq(profiles.userId, id)).returning({ id: profiles.userId });
  if (updated.length === 0) throw new UserError("User not found.");
}

/** Only for a user without history. The database refuses anyone else. */
export async function deleteUser(tx: Tx, id: string) {
  await tx.execute(sql`select app.delete_user(${id}::uuid)`);
}

export async function updateOwnProfile(tx: Tx, userId: string, input: { name: string; phone?: string }) {
  await tx.update(profiles).set({ name: input.name, phone: input.phone ?? null }).where(eq(profiles.userId, userId));
}

export async function finishTour(tx: Tx, userId: string) {
  await tx.update(profiles).set({ tourDoneAt: sql`now()` }).where(eq(profiles.userId, userId));
}

export async function listUsers(tx: Tx) {
  const users = await tx
    .select({ profile: profiles, team: teams.name, department: departments.name })
    .from(profiles)
    .leftJoin(teams, eq(teams.id, profiles.teamId))
    .leftJoin(departments, eq(departments.id, teams.departmentId))
    .orderBy(asc(profiles.name));
  const managed = await managedTeams(tx);
  return users.map((u) => ({ ...u, managedTeamIds: managed.get(u.profile.userId) ?? [] }));
}

/** The IDs of the teams of each manager. */
export async function managedTeams(tx: Tx): Promise<Map<string, string[]>> {
  const rows = await tx.select().from(teamManagers);
  return new Map([...Map.groupBy(rows, (m) => m.managerId)].map(([id, own]) => [id, own.map((m) => m.teamId)]));
}

/** One person with their teams and managers, or null if the current user may not see them. */
export async function personDetails(tx: Tx, id: string) {
  const [row] = await tx
    .select({ profile: profiles, team: teams.name, department: departments.name })
    .from(profiles).leftJoin(teams, eq(teams.id, profiles.teamId)).leftJoin(departments, eq(departments.id, teams.departmentId))
    .where(eq(profiles.userId, id));
  if (!row) return null;
  const managed = await tx
    .select({ team: teams.name, department: departments.name })
    .from(teamManagers).innerJoin(teams, eq(teams.id, teamManagers.teamId)).innerJoin(departments, eq(departments.id, teams.departmentId))
    .where(eq(teamManagers.managerId, id)).orderBy(asc(departments.name), asc(teams.name));
  const managers = row.profile.teamId
    ? await tx.select({ name: profiles.name }).from(teamManagers).innerJoin(profiles, eq(profiles.userId, teamManagers.managerId))
      .where(and(eq(teamManagers.teamId, row.profile.teamId), isNull(profiles.deactivatedAt))).orderBy(asc(profiles.name))
    : [];
  return { ...row, managed, managers: managers.map((m) => m.name) };
}

export type SignupRequest = { id: string; name: string; email: string; phone: string | null; createdAt: Date };

/** People waiting for an admin. Empty for everyone else. */
export async function listSignups(tx: Tx): Promise<SignupRequest[]> {
  const { rows } = await tx.execute<{ id: string; name: string; email: string; phone: string | null; created_at: string | Date }>(sql`select * from app.signup_requests()`);
  return rows.map(({ created_at, ...r }) => ({ ...r, createdAt: new Date(created_at) }));
}

/** Creates the account with the password that the person chose. Returns their email address. */
export async function approveSignup(tx: Tx, requestId: string, input: Omit<UserInput, "email">) {
  const { rows } = await tx.execute<{ user_id: string; email: string }>(sql`select * from app.approve_signup(
    ${requestId}::uuid, ${input.name}, ${input.role}::public.user_role, ${teamFor(input)}::uuid, ${input.phone ?? null}, ${input.joiningDate}::date)`);
  const { user_id: id, email } = rows[0]!;
  await setManagedTeams(tx, id, input.role, input.managedTeamIds);
  return { id, email };
}

export async function rejectSignup(tx: Tx, requestId: string) {
  await tx.execute(sql`select app.reject_signup(${requestId}::uuid)`);
}

/** Teams the current user may see, with their member counts. */
export async function listTeams(tx: Tx, includeArchived = false) {
  const members = tx
    .select({ teamId: profiles.teamId, members: count().as("members") })
    .from(profiles).where(isNull(profiles.deactivatedAt)).groupBy(profiles.teamId).as("m");
  return tx
    .select({
      id: teams.id, name: teams.name, departmentId: teams.departmentId, department: departments.name,
      archivedAt: teams.archivedAt, members: sql<number>`coalesce(${members.members}, 0)::int`,
    })
    .from(teams)
    .innerJoin(departments, eq(departments.id, teams.departmentId))
    .leftJoin(members, eq(members.teamId, teams.id))
    .where(includeArchived ? undefined : isNull(teams.archivedAt))
    .orderBy(asc(departments.name), asc(teams.name));
}

/** "Department: Team" for the teams that a new user belongs to or manages. */
export async function teamNames(tx: Tx, input: Pick<UserInput, "role" | "teamId" | "managedTeamIds">) {
  const ids = input.role === "employee" ? [input.teamId] : input.role === "manager" ? input.managedTeamIds : [];
  return (await listTeams(tx)).filter((t) => ids.includes(t.id)).map((t) => `${t.department}: ${t.name}`);
}

export async function listDepartments(tx: Tx, includeArchived = false) {
  return tx.select().from(departments).where(includeArchived ? undefined : isNull(departments.archivedAt)).orderBy(asc(departments.name));
}

export async function saveDepartment(tx: Tx, input: { id?: string; name: string }) {
  if (input.id) await tx.update(departments).set({ name: input.name }).where(eq(departments.id, input.id));
  else await tx.insert(departments).values({ name: input.name });
}

export async function saveTeam(tx: Tx, input: { id?: string; name: string; departmentId: string }) {
  const values = { name: input.name, departmentId: input.departmentId };
  if (input.id) await tx.update(teams).set(values).where(eq(teams.id, input.id));
  else await tx.insert(teams).values(values);
}

export async function setArchived(tx: Tx, kind: "department" | "team", id: string, archived: boolean) {
  const table = kind === "department" ? departments : teams;
  await tx.update(table).set({ archivedAt: archived ? sql`now()` : null }).where(eq(table.id, id));
}

export async function myTeam(tx: Tx) {
  const { rows } = await tx.execute<{ team_name: string; department_name: string; managers: string[] }>(sql`select * from app.my_team()`);
  const row = rows[0];
  return row ? { team: row.team_name, department: row.department_name, managers: row.managers } : null;
}

export async function auditEntries(tx: Tx, page: number, entity?: string) {
  const size = 50;
  const rows = await tx
    .select({ entry: auditLog, actor: profiles.name })
    .from(auditLog).leftJoin(profiles, eq(profiles.userId, auditLog.actorId))
    .where(entity ? eq(auditLog.entity, entity) : undefined)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id)).limit(size + 1).offset((page - 1) * size);
  return { rows: rows.slice(0, size), hasMore: rows.length > size };
}
