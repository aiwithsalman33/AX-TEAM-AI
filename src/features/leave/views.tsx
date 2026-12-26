import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { SelectField, TextField } from "@/components/fields";
import { DataTable, Empty, Person, Section, Stat, StatGrid, StatusTag, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import type { CurrentUser } from "@/lib/session";
import { addDays, datesBetween, formatDate, formatDateTime, isoWeekday } from "@/lib/time";
import { cancelLeaveAction, decideCancellationAction, decideLeaveAction, overrideLeaveAction } from "./actions";
import { ApplyForm } from "./apply-form";
import { type allBalances, balances, currentLeaveYear, leaveCalendar, type LeaveToDecide, listLeave } from "./service";

type Item = Awaited<ReturnType<typeof listLeave>>[number];
const PART = { full: "", first_half: ", first half", second_half: ", second half" };
const dates = ({ startDate, endDate, dayPart }: Item["request"]) => (startDate === endDate ? formatDate(startDate) : `${formatDate(startDate)} to ${formatDate(endDate)}`) + PART[dayPart];

function Reason({ request }: { request: Item["request"] }) {
  return (
    <span className="block max-w-64 whitespace-normal">
      {request.reason}
      {request.certificateUrl && <a href={request.certificateUrl} target="_blank" rel="noopener noreferrer" className="block underline underline-offset-4">Medical certificate</a>}
      {request.decisionNote && <span className="block text-muted-foreground">{request.isOverride ? "Admin override" : "Reply"}: {request.decisionNote}</span>}
    </span>
  );
}

const Status = ({ request }: { request: Item["request"] }) => (
  <span className="flex gap-1"><StatusTag value={request.status} />{request.status === "approved" && request.cancellationRequestedAt && <Tag tone="warn">Cancellation requested</Tag>}</span>
);

/** Who approved or rejected a request, and when. */
function Decision({ item: { request, decidedBy }, timezone }: { item: Item; timezone: string }) {
  if (!request.decidedAt) return <span className="text-muted-foreground">{request.status === "pending" ? "Waiting" : "–"}</span>;
  return (
    <span className="block">
      {decidedBy ?? "–"} {request.isOverride && <Tag tone="warn">Override</Tag>}
      <span className="block text-xs text-muted-foreground">{formatDateTime(request.decidedAt, timezone)}</span>
    </span>
  );
}

/** Balances, the application form and the user's own requests. */
export async function MyLeave({ user }: { user: CurrentUser }) {
  const { own, requests } = await withUser(user.id, async (tx) => ({
    own: await balances(tx, user.id, await currentLeaveYear(tx)), requests: await listLeave(tx, { userId: user.id, limit: 100 }),
  }));
  const types = own.map(({ type: t }) => ({
    id: t.id, name: t.name,
    hint: `${t.noticeDays === 0 ? "Can start today." : `Needs ${t.noticeDays} day(s) of notice.`}${t.certificateAfterDays === null ? "" : ` More than ${t.certificateAfterDays} days needs a medical certificate.`}`,
  }));
  return (
    <>
      <StatGrid>
        {own.map((b) => <Stat key={b.type.id} label={b.type.name} value={b.balance ?? `${b.used} used`} hint={b.balance === null ? "No limit" : `days left. ${b.used} used${b.pending ? `, ${b.pending} pending` : ""}`} />)}
      </StatGrid>
      <Section title="My requests" action={<FormDialog trigger="Apply for leave" title="Apply for leave" variant="default"><ApplyForm types={types} /></FormDialog>}>
        <DataTable
          head={["Dates", "Type", "Days", "Reason", "Status", "Decided by", ""]} empty="You have not applied for leave."
          rows={requests.map((r) => ({
            key: r.request.id,
            cells: [
              dates(r.request), r.type, r.days, <Reason key="r" request={r.request} />, <Status key="s" request={r.request} />, <Decision key="d" item={r} timezone={user.timezone} />,
              (r.request.status === "pending" || (r.request.status === "approved" && !r.request.cancellationRequestedAt)) && (
                <ActionButton key="c" action={cancelLeaveAction} values={{ id: r.request.id }} variant="outline" size="sm" confirm={r.request.status === "approved" ? "Ask to cancel this approved leave? It stays approved until this is accepted." : "Cancel this request?"}>Cancel</ActionButton>
              ),
            ],
          }))}
        />
      </Section>
    </>
  );
}

const Hidden = ({ values }: { values: Record<string, string> }) => <>{Object.entries(values).map(([n, v]) => <input key={n} type="hidden" name={n} value={v} />)}</>;

/** `base` is the address of the page with a person's details. */
export function LeaveDecisions({ items, isAdmin, base }: { items: LeaveToDecide[]; isAdmin: boolean; base: string }) {
  return (
    <DataTable
      head={["Name", "Dates", "Type", "Days", "Reason", "Status", ""]} empty="No requests are waiting."
      rows={items.map((r) => {
        const id = r.request.id;
        const managerDecides = isAdmin && r.hasManager;
        return {
          key: id,
          cells: [
            <Person key="n" name={r.name} detail={r.team ?? "Manager"} href={`${base}/${r.request.userId}`} />,
            <span key="d" className="block">{dates(r.request)}{r.overlaps.length > 0 && <span className="block text-amber-800 dark:text-amber-300">Also away: {r.overlaps.join(", ")}</span>}</span>,
            r.type, r.days, <Reason key="r" request={r.request} />, <Status key="s" request={r.request} />,
            managerDecides ? <OverrideButton key="o" id={id} name={r.name} /> : r.request.status === "approved" ? (
              <span key="x" className="flex gap-2">
                <ActionButton action={decideCancellationAction} values={{ id, decision: "accept" }} size="sm">Accept cancellation</ActionButton>
                <ActionButton action={decideCancellationAction} values={{ id, decision: "decline" }} size="sm" variant="outline">Decline</ActionButton>
              </span>
            ) : (
              <span key="x" className="flex gap-2">
                <ActionButton action={decideLeaveAction} values={{ id, decision: "approved" }} size="sm" confirm={r.overlaps.length ? `${r.overlaps.join(", ")} will also be away. Approve anyway?` : undefined}>Approve</ActionButton>
                <FormDialog trigger="Reject" title={`Reject ${r.name}'s leave`}>
                  <ActionForm action={decideLeaveAction} submit="Reject" variant="destructive"><Hidden values={{ id, decision: "rejected" }} /><TextField label="Reason" name="note" required maxLength={500} /></ActionForm>
                </FormDialog>
              </span>
            ),
          ],
        };
      })}
    />
  );
}

export function OverrideButton({ id, name }: { id: string; name: string }) {
  return (
    <FormDialog trigger="Override" title={`Override ${name}'s leave`} description="Your reason is recorded and shown to the employee.">
      <ActionForm action={overrideLeaveAction} submit="Override">
        <Hidden values={{ id }} />
        <SelectField label="New status" name="status" options={[{ value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "cancelled", label: "Cancelled" }]} />
        <TextField label="Reason" name="reason" required maxLength={500} />
      </ActionForm>
    </FormDialog>
  );
}

/** Every request with its reason, decision, approver and time. Without `base`, the names are left out. */
export function LeaveTable({ items, admin = false, base, timezone }: { items: Item[]; admin?: boolean; base?: string; timezone: string }) {
  return (
    <DataTable
      head={[...(base ? ["Name"] : []), "Dates", "Type", "Days", "Requested", "Reason", "Status", "Decided by", ...(admin ? [""] : [])]} empty="There is no leave to show."
      rows={items.map((r) => ({
        key: r.request.id,
        cells: [
          ...(base ? [<Person key="n" name={r.name} detail={r.team ?? "Manager"} href={`${base}/${r.request.userId}`} />] : []),
          dates(r.request), r.type, r.days, formatDateTime(r.request.createdAt, timezone), <Reason key="r" request={r.request} />, <Status key="s" request={r.request} />,
          <Decision key="d" item={r} timezone={timezone} />, ...(admin ? [<OverrideButton key="o" id={r.request.id} name={r.name} />] : []),
        ],
      }))}
    />
  );
}

/** Days left, with days used, for each person and leave type. */
export function BalanceTable({ balances: { types, people }, base }: { balances: Awaited<ReturnType<typeof allBalances>>; base: string }) {
  return (
    <DataTable
      head={["Name", ...types.map((t) => t.name)]} empty="There is nobody here yet."
      rows={people.map((p) => ({
        key: p.id,
        cells: [
          <Person key="n" name={p.name} detail={p.team ?? "Manager"} href={`${base}/${p.id}`} />,
          ...p.days.map((d, i) => <span key={i} className="block tabular-nums">{d.left === null ? "No limit" : `${d.left} left`}<span className="block text-xs text-muted-foreground">{d.used} used</span></span>),
        ],
      }))}
    />
  );
}

/** People on approved leave today and soon, first day first. */
export function AwayList({ items, today, base }: { items: Item[]; today: string; base: string }) {
  if (items.length === 0) return <Empty>Nobody is away in the next 7 days.</Empty>;
  return (
    <ul className="grid gap-3">
      {items.toSorted((a, b) => a.request.startDate.localeCompare(b.request.startDate)).map((r) => (
        <li key={r.request.id} className="flex items-center justify-between gap-3">
          <Person name={r.name} detail={`${r.type}, ${dates(r.request)}`} href={`${base}/${r.request.userId}`} />
          {r.request.startDate <= today ? <Tag tone="info">Away today</Tag> : <Tag>Soon</Tag>}
        </li>
      ))}
    </ul>
  );
}

export async function LeaveCalendar({ user, month }: { user: CurrentUser; month: string }) {
  const from = `${month}-01`;
  const next = addDays(from, 32).slice(0, 7);
  const previous = addDays(from, -1).slice(0, 7);
  const items = await withUser(user.id, (tx) => leaveCalendar(tx, from, addDays(`${next}-01`, -1)));
  const byDate = Map.groupBy(items, (i) => i.date);
  const title = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${from}T00:00:00Z`));
  const link = (m: string, label: string) => <a href={`?month=${m}`} className="text-sm underline underline-offset-4">{label}</a>;
  return (
    <Section title={`Leave calendar, ${title}`} action={<span className="flex gap-3">{link(previous, "Previous month")}{link(next, "Next month")}</span>}>
      {items.length === 0 && <Empty>Nobody is on leave this month.</Empty>}
      <div aria-hidden className="mb-1 grid grid-cols-7 gap-1 text-xs text-muted-foreground max-sm:hidden">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="px-1.5">{d}</span>)}
      </div>
      <ol className="grid grid-cols-1 gap-1 sm:grid-cols-7">
        {datesBetween(from, addDays(`${next}-01`, -1)).map((date, i) => {
          const away = byDate.get(date) ?? [];
          return (
            <li key={date} style={i === 0 ? { gridColumnStart: `var(--start)`, ["--start" as string]: isoWeekday(date) } : undefined} className={`min-h-16 rounded-lg border p-1.5 text-xs ${away.length === 0 ? "max-sm:hidden" : ""} ${i === 0 ? "max-sm:![grid-column-start:auto]" : ""}`}>
              <span className="text-muted-foreground"><span className="sm:hidden">{formatDate(date)}</span><span className="max-sm:hidden">{Number(date.slice(8))}</span></span>
              {away.map((a, n) => <span key={n} className={`mt-1 block truncate rounded px-1 ${a.status === "approved" ? "bg-accent text-accent-foreground" : "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"}`}>{a.name}{a.amount === 0.5 && " (half)"}{a.status === "pending" && " (pending)"}</span>)}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

export const parseMonth = (value: string | undefined, today: string) => (value && /^20\d\d-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7));
