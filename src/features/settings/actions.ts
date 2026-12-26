"use server";

import { z } from "zod";
import { userAction } from "@/lib/action";
import { checkbox, date, id, optionalId, text, time } from "@/lib/validation";
import * as settings from "./service";

const number = (label: string, min: number, max: number) =>
  z.coerce.number({ error: `${label} is required.` }).min(min, `${label} must be at least ${min}.`).max(max, `${label} must be at most ${max}.`);
const wholeNumber = (label: string, min: number, max: number) => number(label, min, max).int(`${label} must be a whole number.`);

export const saveCompanyAction = userAction(
  ["admin"],
  z.object({
    timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || ["UTC", "Asia/Kolkata"].includes(tz), "Choose a timezone from the list."),
    openSessionLimitHours: wholeNumber("The limit", 1, 48),
    leaveYearStartMonth: wholeNumber("The month", 1, 12),
    prorateByJoiningDate: checkbox,
  }),
  async ({ tx }, input) => {
    await settings.saveCompany(tx, input);
    return "Settings saved.";
  },
);

export const saveShiftAction = userAction(
  ["admin"],
  z.object({
    effectiveFrom: date, startTime: time, endTime: time,
    graceMinutes: wholeNumber("The grace period", 0, 240),
    weeklyOffDays: z.array(z.coerce.number().int().min(1).max(7)).default([]),
  }),
  async ({ tx }, input) => {
    await settings.saveShift(tx, input);
    return "Shift saved.";
  },
);

export const deleteShiftAction = userAction(["admin"], z.object({ id }), async ({ tx }, input) => {
  await settings.deleteShift(tx, input.id);
  return "Upcoming shift removed.";
});

export const addHolidayAction = userAction(["admin"], z.object({ date, name: text("Name", 100) }), async ({ tx }, input) => {
  await settings.addHoliday(tx, input);
  return "Holiday added.";
});

export const deleteHolidayAction = userAction(["admin"], z.object({ id }), async ({ tx }, input) => {
  await settings.deleteHoliday(tx, input.id);
  return "Holiday removed.";
});

export const saveLeaveTypeAction = userAction(
  ["admin"],
  z.object({
    id: optionalId,
    name: text("Name", 50),
    daysPerYear: number("Days per year", 0, 366).optional().transform((v) => v ?? null),
    noticeDays: wholeNumber("Notice", 0, 365),
    carryForwardMaxDays: number("Carry forward", 0, 366).default(0),
    certificateAfterDays: number("The certificate rule", 0, 366).optional().transform((v) => v ?? null),
    archived: checkbox,
  }),
  async ({ tx }, input) => {
    await settings.saveLeaveType(tx, input);
    return "Leave type saved.";
  },
);
