import type { Metadata } from "next";
import { ActionForm, FormDialog } from "@/components/action-form";
import { Field, SelectField, TextField } from "@/components/fields";
import { PageTitle, Section } from "@/components/page";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { adjustBalanceAction } from "@/features/leave/actions";
import { allBalances, currentLeaveYear, leaveToDecide, listLeave } from "@/features/leave/service";
import { BalanceTable, LeaveCalendar, LeaveDecisions, LeaveTable, parseMonth } from "@/features/leave/views";
import { loadSettings } from "@/features/settings/service";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Leave" };

export default async function AdminLeave({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("admin");
  const { month: requested } = await searchParams;
  const data = await withUser(user.id, async (tx) => {
    const { today } = await clock(tx);
    const month = parseMonth(requested, today);
    const year = await currentLeaveYear(tx);
    return {
      month, waiting: await leaveToDecide(tx, user), all: await listLeave(tx, { limit: 200 }),
      settings: await loadSettings(tx), year, balances: await allBalances(tx, year),
    };
  });
  return (
    <>
      <PageTitle title="Leave">
        <FormDialog trigger="Adjust a balance" title="Adjust a leave balance" description="The adjustment is added to the ledger with your reason.">
          <ActionForm action={adjustBalanceAction} submit="Adjust">
            <SelectField label="Person" name="userId" placeholder="Choose a person" required options={data.balances.people.map((p) => ({ value: p.id, label: p.name }))} />
            <SelectField label="Leave type" name="leaveTypeId" options={data.settings.leaveTypes.filter((t) => t.daysPerYear !== null && !t.archivedAt).map((t) => ({ value: t.id, label: t.name }))} />
            <Field label="Leave year" name="year" type="number" defaultValue={data.year} required />
            <Field label="Days" name="amount" type="number" step="0.5" required hint="Use a minus sign to remove days." />
            <TextField label="Reason" name="note" required maxLength={500} />
          </ActionForm>
        </FormDialog>
      </PageTitle>
      <Section title="Waiting for a decision"><LeaveDecisions items={data.waiting} isAdmin base="/admin/users" /></Section>
      <LeaveCalendar user={user} month={data.month} />
      <Section title="Leave requests and approvals"><LeaveTable items={data.all} admin base="/admin/users" timezone={user.timezone} /></Section>
      <Section title={`Leave balances, ${data.year}`}><BalanceTable balances={data.balances} base="/admin/users" /></Section>
    </>
  );
}
