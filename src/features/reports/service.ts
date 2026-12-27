import { z } from "zod";
import type { Tx } from "@/db/client";
import type { CsvValue } from "@/lib/csv";
import { startOfMonth, toLocalDateTime } from "@/lib/time";
import { date, optionalId } from "@/lib/validation";
import { attendanceDays, clock } from "../attendance/service";
import { listLeave } from "../leave/service";
import { isOverdue, listTasks, taskExtras, timeByDay } from "../tasks/service";
import { STATUS_LABEL, STATUSES, taskKey, TYPE_LABEL } from "../tasks/workflow";

export const REPORTS = { attendance: "Attendance", tasks: "Tasks", time: "Time on tasks", leave: "Leave" } as const;
export type ReportKind = keyof typeof REPORTS;

export const DAY_LABELS = {
  present: "Present", absent: "Absent", on_leave: "On leave", holiday: "Holiday",
  weekly_off: "Weekly off", upcoming: "Not checked in", needs_correction: "Needs correction",
} as const;

const blank = z.literal("").transform(() => undefined);
const filterSchema = z
  .object({ from: blank.or(date).optional(), to: blank.or(date).optional(), department: blank.or(optionalId), team: blank.or(optionalId) })
  .refine((f) => !f.from || !f.to || Date.parse(f.to) - Date.parse(f.from) <= 366 * 86_400_000, "Choose a range of one year or less.");

export type ReportFilter = { from: string; to: string; department?: string; team?: string };

/** Defaults to this month. Returns an error message for a filter that makes no sense. */
export function parseFilter(input: Record<string, unknown>, today: string): { filter: ReportFilter; error?: string } {
  const defaults = { from: startOfMonth(today), to: today };
  const parsed = filterSchema.safeParse(input);
  if (!parsed.success) return { filter: defaults, error: parsed.error.issues[0]?.message };
  const { from, to, ...rest } = parsed.data;
  const filter = { from: from ?? (to ? startOfMonth(to) : defaults.from), to: to ?? defaults.to, ...rest };
  if (filter.from > filter.to) return { filter: defaults, error: "The start date must not be after the end date." };
  if (Date.parse(filter.to) - Date.parse(filter.from) > 366 * 86_400_000) return { filter: defaults, error: "Choose a range of one year or less." };
  return { filter };
}

export type Report = { header: string[]; rows: CsvValue[][]; summary: [string, string | number][] };

const hours = (ms: number) => Math.round(ms / 36_000) / 100;
const label = (value: string) => value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

/** Row-level security limits every report: company, own teams or own records. */
export async function buildReport(tx: Tx, kind: ReportKind, f: ReportFilter): Promise<Report> {
  const { timezone, today } = await clock(tx);
  const local = (at: Date | null) => (at ? toLocalDateTime(at, timezone).replace("T", " ") : "");
  const scope = { departmentId: f.department, teamId: f.team };

  if (kind === "attendance") {
    const days = await attendanceDays(tx, f.from, f.to, scope);
    const n = (test: (d: (typeof days)[number]) => boolean) => days.filter(test).length;
    return {
      header: ["Date", "Employee", "Department", "Team", "Status", "Check in", "Check out", "Hours worked", "Break hours", "Sessions", "Late", "Early exit"],
      rows: days.map((d) => [
        d.date, d.name, d.department, d.team, DAY_LABELS[d.kind], local(d.firstCheckIn), local(d.lastCheckOut),
        hours(d.workedMs), hours(d.breakMs), d.sessions, d.late ? "Yes" : "", d.earlyExit ? "Yes" : "",
      ]),
      summary: [
        ["Hours worked", hours(days.reduce((sum, d) => sum + d.workedMs, 0))], ["Days present", n((d) => d.kind === "present")],
        ["Days absent", n((d) => d.kind === "absent")], ["Days on leave", n((d) => d.leave === "full")],
        ["Late arrivals", n((d) => d.late)], ["Early exits", n((d) => d.earlyExit)], ["Needs correction", n((d) => d.kind === "needs_correction")],
      ],
    };
  }

  if (kind === "tasks") {
    const list = await listTasks(tx, { ...scope, from: f.from, to: f.to }, timezone);
    const n = (test: (t: (typeof list)[number]) => boolean) => list.filter(test).length;
    const extras = await taskExtras(tx, list.map((t) => t.task.id));
    return {
      header: ["Key", "Created", "Task", "Type", "Department", "Team", "Assignee", "Priority", "Status", "Due", "Overdue", "Completed", "Project", "Hours"],
      rows: list.map(({ task, team, department, assignee, completedAt }) => [
        taskKey(task.number), local(task.createdAt), task.title, TYPE_LABEL[task.type], department ?? "", team ?? "", assignee ?? "", label(task.priority), STATUS_LABEL[task.status],
        task.dueDate ?? "", isOverdue(task, today) ? "Yes" : "", local(completedAt ? new Date(completedAt) : null),
        extras(task.id).project ?? "", hours(extras(task.id).ms),
      ]),
      summary: [
        ["Tasks", list.length], ...STATUSES.map((s): [string, number] => [STATUS_LABEL[s], n((t) => t.task.status === s)]), ["Overdue", n((t) => isOverdue(t.task, today))],
      ],
    };
  }

  if (kind === "time") {
    const list = await timeByDay(tx, { ...scope, from: f.from, to: f.to }, timezone);
    return {
      header: ["Date", "Employee", "Department", "Team", "Project", "Task", "Hours"],
      rows: list.map((t) => [t.date, t.name, t.department ?? "", t.team ?? "", t.project ?? "", t.task, hours(t.ms)]),
      summary: [
        ["Hours on tasks", hours(list.reduce((sum, t) => sum + t.ms, 0))], ["Tasks", new Set(list.map((t) => t.taskId)).size],
        ["People", new Set(list.map((t) => t.userId)).size], ["Projects", new Set(list.flatMap((t) => t.project ?? [])).size],
      ],
    };
  }

  const list = await listLeave(tx, { ...scope, from: f.from, to: f.to });
  const daysWith = (status: string) => list.filter((l) => l.request.status === status).reduce((sum, l) => sum + l.days, 0);
  return {
    header: ["Employee", "Role", "Team", "Leave type", "From", "To", "Day", "Days", "Status", "Reason", "Decision note", "Overridden", "Applied", "Decided by", "Decided"],
    rows: list.map((l) => [
      l.name, label(l.role), l.team ?? "", l.type, l.request.startDate, l.request.endDate, label(l.request.dayPart), l.days,
      label(l.request.status), l.request.reason, l.request.decisionNote ?? "", l.request.isOverride ? "Yes" : "", local(l.request.createdAt),
      l.decidedBy ?? "", local(l.request.decidedAt),
    ]),
    summary: [["Requests", list.length], ["Approved days", daysWith("approved")], ["Pending days", daysWith("pending")]],
  };
}
