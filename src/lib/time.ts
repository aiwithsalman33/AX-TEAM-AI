/** Times are stored in UTC and shown in the company timezone. Dates are "YYYY-MM-DD" strings. */

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Creating a formatter costs far more than using one, and reports format thousands of times. */
function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(options);
  let found = formatters.get(key);
  if (!found) formatters.set(key, (found = new Intl.DateTimeFormat(locale, options)));
  return found;
}

function parts(at: Date, timezone: string) {
  const map: Record<string, string> = {};
  for (const p of formatter("en-CA", {
    timeZone: timezone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at)) map[p.type] = p.value;
  return map;
}

export function toLocalDate(at: Date, timezone: string): string {
  const p = parts(at, timezone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "YYYY-MM-DDTHH:mm" in the given timezone, for datetime-local inputs. */
export function toLocalDateTime(at: Date, timezone: string): string {
  const p = parts(at, timezone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Converts local wall-clock time to an instant, including across daylight-saving changes. */
export function fromLocal(date: string, time: string, timezone: string): Date {
  const wanted = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), timezone);
    const shown = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    if (shown === wanted) break;
    guess += wanted - shown;
  }
  return new Date(guess);
}

export const fromLocalDateTime = (value: string, timezone: string) => {
  const [date, time] = value.split("T") as [string, string];
  return fromLocal(date, time.slice(0, 5), timezone);
};

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** 1 = Monday, 7 = Sunday. */
export const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

export const startOfWeek = (date: string) => addDays(date, 1 - isoWeekday(date));
export const startOfMonth = (date: string) => `${date.slice(0, 7)}-01`;

export const formatTime = (at: Date | null | undefined, timezone: string) =>
  at ? formatter("en-IN", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: true }).format(at) : "–";

export const formatDateTime = (at: Date | null | undefined, timezone: string) =>
  at
    ? formatter("en-IN", { timeZone: timezone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(at)
    : "–";

export const formatDate = (date: string | null | undefined) =>
  date
    ? formatter("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00Z`))
    : "–";

export function formatDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
