import type { Metadata } from "next";
import { ActionButton, ActionForm, FormDialog } from "@/components/action-form";
import { CheckField, Field, SelectField } from "@/components/fields";
import { DataTable, PageTitle, Section, Tag } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { shiftFor } from "@/features/attendance/summary";
import { addHolidayAction, deleteHolidayAction, deleteShiftAction, saveCompanyAction, saveLeaveTypeAction, saveShiftAction, sendTestEmailAction } from "@/features/settings/actions";
import { loadSettings } from "@/features/settings/service";
import { mailEnabled } from "@/lib/mail";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";

export const metadata: Metadata = { title: "Company settings" };

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(Date.UTC(2026, i, 1)) }));

export default async function SettingsPage() {
  const user = await requireUser("admin");
  const { company, shifts, holidays, leaveTypes, today } = await withUser(user.id, async (tx) => ({ ...(await loadSettings(tx)), ...(await clock(tx)) }));
  const current = shiftFor(today, shifts);
  const zones = [...new Set([company.timezone, "Asia/Kolkata", "UTC", ...Intl.supportedValuesOf("timeZone")])];
  const leaveForm = (t?: (typeof leaveTypes)[number]) => (
    <ActionForm action={saveLeaveTypeAction} submit="Save">
      {t && <input type="hidden" name="id" value={t.id} />}
      <Field label="Name" name="name" defaultValue={t?.name} required maxLength={50} />
      <Field label="Days per year" name="daysPerYear" type="number" step="0.5" min={0} defaultValue={t?.daysPerYear ?? ""} hint="Leave empty for no limit." />
      <Field label="Notice in days" name="noticeDays" type="number" min={0} defaultValue={t?.noticeDays ?? 0} required hint="0 allows the same day." />
      <Field label="Carry forward up to (days)" name="carryForwardMaxDays" type="number" step="0.5" min={0} defaultValue={t?.carryForwardMaxDays ?? 0} hint="0 means no carry forward." />
      <Field label="Certificate needed above (days)" name="certificateAfterDays" type="number" step="0.5" min={0} defaultValue={t?.certificateAfterDays ?? ""} hint="Leave empty if never needed." />
      <CheckField label="Archived (nobody can apply)" name="archived" defaultChecked={!!t?.archivedAt} />
    </ActionForm>
  );
  return (
    <>
      <PageTitle title="Company settings" description="These apply to everyone. Your own profile and password are under Settings." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Shift">
          <ActionForm action={saveShiftAction} submit="Save shift" keepValues>
            <Field label="Applies from" name="effectiveFrom" type="date" min={today} defaultValue={today} required hint="Earlier attendance keeps the shift it was recorded under." />
            <div className="grid grid-cols-2 gap-4">
              <Field label="Start" name="startTime" type="time" defaultValue={current?.startTime.slice(0, 5)} required />
              <Field label="End" name="endTime" type="time" defaultValue={current?.endTime.slice(0, 5)} required />
            </div>
            <Field label="Grace period in minutes" name="graceMinutes" type="number" min={0} max={240} defaultValue={current?.graceMinutes} required />
            <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-1 text-sm font-medium">Weekly off days</legend>
              {DAYS.map((d, i) => <CheckField key={d} label={d} name="weeklyOffDays[]" value={i + 1} defaultChecked={current?.weeklyOffDays.includes(i + 1)} />)}
            </fieldset>
          </ActionForm>
          {shifts.filter((s) => s.effectiveFrom > today).map((s) => (
            <p key={s.id} className="mt-3 flex items-center justify-between gap-2 text-sm">From {formatDate(s.effectiveFrom)}: {s.startTime.slice(0, 5)} to {s.endTime.slice(0, 5)} <ActionButton action={deleteShiftAction} values={{ id: s.id }} variant="outline" size="sm">Remove</ActionButton></p>
          ))}
        </Section>
        <Section title="Company">
          <ActionForm action={saveCompanyAction} submit="Save" keepValues>
            <SelectField label="Timezone" name="timezone" defaultValue={company.timezone} options={zones.map((z) => ({ value: z, label: z }))} />
            <Field label="Flag a forgotten check-out after (hours)" name="openSessionLimitHours" type="number" min={1} max={48} defaultValue={company.openSessionLimitHours} required />
            <SelectField label="Leave year starts in" name="leaveYearStartMonth" defaultValue={company.leaveYearStartMonth} options={MONTHS} hint="This and the next setting are locked once leave has been requested or adjusted." />
            <CheckField label="Pro-rate leave from the joining month" name="prorateByJoiningDate" defaultChecked={company.prorateByJoiningDate} />
          </ActionForm>
        </Section>
      </div>
      <Section title="Email" action={mailEnabled() ? <Tag tone="good">On</Tag> : <Tag>Off</Tag>}>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          {mailEnabled()
            ? <><p>Users can reset a forgotten password by email, and managers are told about leave requests. A test goes to {user.email}.</p><ActionButton action={sendTestEmailAction} variant="outline" size="sm">Send test email</ActionButton></>
            : <p>Set the SMTP values in the server&apos;s environment to send welcome emails, leave emails and password links. Until then, reset passwords under Users.</p>}
        </div>
      </Section>
      <Section title="Leave types" action={<FormDialog trigger="New leave type" title="New leave type" variant="default">{leaveForm()}</FormDialog>}>
        <DataTable
          head={["Name", "Days per year", "Notice", "Carry forward", "Certificate", "Status", ""]} empty="There are no leave types."
          rows={leaveTypes.map((t) => ({
            key: t.id,
            cells: [t.name, t.daysPerYear ?? "No limit", t.noticeDays === 0 ? "Same day" : `${t.noticeDays} day(s)`, t.carryForwardMaxDays ? `Up to ${t.carryForwardMaxDays}` : "No",
              t.certificateAfterDays === null ? "No" : `Above ${t.certificateAfterDays} day(s)`, t.archivedAt ? <Tag key="s">Archived</Tag> : <Tag key="s" tone="good">Active</Tag>,
              <FormDialog key="e" trigger="Edit" title={`Edit ${t.name}`} description="A new yearly allowance adjusts current balances.">{leaveForm(t)}</FormDialog>],
          }))}
        />
      </Section>
      <Section title="Holidays" action={
        <FormDialog trigger="Add holiday" title="Add holiday" description="Leave that is already requested is not recalculated." variant="default">
          <ActionForm action={addHolidayAction} submit="Add"><Field label="Date" name="date" type="date" required /><Field label="Name" name="name" required maxLength={100} /></ActionForm>
        </FormDialog>}>
        <DataTable head={["Date", "Name", ""]} empty="No holidays have been added." rows={holidays.map((h) => ({ key: h.id, cells: [formatDate(h.date), h.name, <ActionButton key="d" action={deleteHolidayAction} values={{ id: h.id }} variant="outline" size="sm" confirm={`Remove ${h.name}?`}>Remove</ActionButton>] }))} />
      </Section>
    </>
  );
}
