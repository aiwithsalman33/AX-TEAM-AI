import { asc, eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { companySettings, holidays, leaveTypes, shiftSettings } from "@/db/schema";

export async function loadSettings(tx: Tx) {
  const [company] = await tx.select().from(companySettings);
  return {
    company: company!,
    shifts: await tx.select().from(shiftSettings).orderBy(asc(shiftSettings.effectiveFrom)),
    holidays: await tx.select().from(holidays).orderBy(asc(holidays.date)),
    leaveTypes: await tx.select().from(leaveTypes).orderBy(asc(leaveTypes.name)),
  };
}

export async function saveCompany(tx: Tx, input: Pick<typeof companySettings.$inferInsert, "timezone" | "openSessionLimitHours" | "leaveYearStartMonth" | "prorateByJoiningDate">) {
  await tx.update(companySettings).set(input).where(eq(companySettings.id, 1));
}

/** A shift applies from a date, so earlier attendance keeps its own rules. */
export async function saveShift(tx: Tx, input: typeof shiftSettings.$inferInsert) {
  const { effectiveFrom, ...rest } = input;
  await tx.insert(shiftSettings).values({ effectiveFrom, ...rest }).onConflictDoUpdate({ target: shiftSettings.effectiveFrom, set: rest });
}

export async function deleteShift(tx: Tx, id: string) {
  await tx.delete(shiftSettings).where(eq(shiftSettings.id, id));
}

export async function addHoliday(tx: Tx, input: { date: string; name: string }) {
  await tx.insert(holidays).values(input);
}

export async function deleteHoliday(tx: Tx, id: string) {
  await tx.delete(holidays).where(eq(holidays.id, id));
}

export async function saveLeaveType(tx: Tx, input: Omit<typeof leaveTypes.$inferInsert, "archivedAt"> & { archived: boolean }) {
  const { id, archived, ...rest } = input;
  const values = { ...rest, archivedAt: archived ? new Date() : null };
  if (id) await tx.update(leaveTypes).set(values).where(eq(leaveTypes.id, id));
  else await tx.insert(leaveTypes).values(values);
}
