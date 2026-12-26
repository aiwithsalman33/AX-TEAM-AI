import { ZodError } from "zod";

/** A problem the user can understand and fix. */
export class UserError extends Error {}

const CONSTRAINTS: Record<string, string> = {
  work_sessions_one_open: "You are already checked in.",
  breaks_one_open: "You are already on a break.",
  leave_requests_no_overlap: "You already have leave on these dates.",
  leave_requests_half_day: "A half day must start and end on the same date.",
  leave_requests_dates: "The end date must not be before the start date.",
  leave_requests_rejection_note: "Give a reason for the rejection.",
  leave_requests_override_note: "Give a reason for the override.",
  leave_requests_certificate: "The certificate must be an https link on drive.google.com.",
  task_links_drive_only: "Only https links on drive.google.com are accepted.",
  correction_requests_one_pending: "This session already has a pending request.",
  departments_active_name: "A department with this name already exists.",
  teams_active_name: "This department already has a team with this name.",
  profiles_email: "Another user has this email address.",
  user_email_unique: "Another user has this email address.",
  profiles_team_matches_role: "An employee needs a team. Admins and managers do not belong to one.",
  holidays_date_unique: "There is already a holiday on this date.",
  leave_types_name_unique: "A leave type with this name already exists.",
  projects_dates: "The due date must not be before the start date.",
  shift_settings_times: "The start and end time must differ.",
};

type PgError = { code: string; message: string; constraint?: string };

function findPgError(error: unknown): PgError | undefined {
  for (let e = error as { cause?: unknown; code?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e as unknown as PgError;
  }
}

/** A safe message for the user, or null when the error is unexpected. */
export function userMessage(error: unknown): string | null {
  if (error instanceof UserError) return error.message;
  if (error instanceof ZodError) return error.issues[0]?.message ?? "Check the form.";
  const pg = findPgError(error);
  if (!pg) return null;
  if (pg.constraint) return CONSTRAINTS[pg.constraint] ?? null;
  if (pg.code === "42501" && /row-level security|permission denied/.test(pg.message)) return "You do not have access to this.";
  if (pg.code === "42501" || pg.code === "23514") return `${pg.message}.`;
  return null;
}
