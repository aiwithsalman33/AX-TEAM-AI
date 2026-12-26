import { Field, SelectField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import type { ReportFilter } from "./service";

export function ReportFilterForm({ filter, error, departments, teams, kind }: {
  kind?: string; filter: ReportFilter; error?: string; departments?: { id: string; name: string }[]; teams?: { id: string; name: string; department: string }[];
}) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4">
      {kind && <input type="hidden" name="kind" value={kind} />}
      <Field label="From" name="from" type="date" defaultValue={filter.from} />
      <Field label="To" name="to" type="date" defaultValue={filter.to} />
      {departments && <SelectField label="Department" name="department" defaultValue={filter.department ?? ""} placeholder="All" options={departments.map((d) => ({ value: d.id, label: d.name }))} />}
      {teams && <SelectField label="Team" name="team" defaultValue={filter.team ?? ""} placeholder="All" options={teams.map((t) => ({ value: t.id, label: `${t.department}: ${t.name}` }))} />}
      <Button type="submit" variant="outline">Apply</Button>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </form>
  );
}
