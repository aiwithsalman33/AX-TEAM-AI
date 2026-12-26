import Link from "next/link";
import { DataTable, PageTitle, Section, Stat, StatGrid } from "@/components/page";
import { Button } from "@/components/ui/button";
import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { listDepartments, listTeams } from "@/features/people/service";
import type { CurrentUser } from "@/lib/session";
import { ReportFilterForm } from "./filter-form";
import { buildReport, parseFilter, type ReportKind, REPORTS } from "./service";

const SHOWN = 200;

export async function ReportsPage({ user, params }: { user: CurrentUser; params: Record<string, string> }) {
  const kind: ReportKind = Object.hasOwn(REPORTS, params.kind ?? "") ? (params.kind as ReportKind) : "attendance";
  const data = await withUser(user.id, async (tx) => {
    const parsed = parseFilter(params, (await clock(tx)).today);
    return { ...parsed, report: await buildReport(tx, kind, parsed.filter), departments: await listDepartments(tx), teams: await listTeams(tx) };
  });
  const { filter, report } = data;
  const query = (k: string) => new URLSearchParams({ kind: k, ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)) } as Record<string, string>).toString();
  return (
    <>
      <PageTitle title="Reports" description={user.role === "admin" ? "Whole company" : user.role === "manager" ? "Your teams" : "Your own records"}>
        <Button asChild><a href={`/api/reports/${kind}?${query(kind)}`} download>Download CSV</a></Button>
      </PageTitle>
      <nav aria-label="Report" className="flex gap-2">
        {Object.entries(REPORTS).map(([k, name]) => (
          <Button key={k} asChild size="sm" variant={k === kind ? "default" : "outline"}><Link href={`?${query(k)}`} aria-current={k === kind ? "page" : undefined}>{name}</Link></Button>
        ))}
      </nav>
      <ReportFilterForm filter={filter} error={data.error} departments={user.role === "admin" ? data.departments : undefined} teams={user.role === "employee" ? undefined : data.teams} kind={kind} />
      <StatGrid>{report.summary.map(([label, value]) => <Stat key={label} label={label} value={value} />)}</StatGrid>
      <Section title={REPORTS[kind]}>
        <DataTable head={report.header} empty="There is nothing in this period." rows={report.rows.slice(0, SHOWN).map((cells, i) => ({ key: String(i), cells: cells.map((c) => <span key="c" className="block max-w-64 truncate">{c === "" ? "–" : String(c ?? "–")}</span>) }))} />
        {report.rows.length > SHOWN && <p className="mt-3 text-sm text-muted-foreground">Showing the first {SHOWN} of {report.rows.length} rows. The CSV file contains all of them.</p>}
      </Section>
    </>
  );
}
