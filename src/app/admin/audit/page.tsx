import type { Metadata } from "next";
import { DataTable, PageTitle, Section, TextLink } from "@/components/page";
import { withUser } from "@/db/client";
import { auditEntries } from "@/features/people/service";
import { requireUser } from "@/lib/session";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Audit log" };

type Row = Record<string, unknown> | null;
const show = (value: unknown) => (value === null || value === undefined ? "empty" : typeof value === "string" ? value : JSON.stringify(value));

function Changes({ before, after }: { before: Row; after: Row }) {
  const keys = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]));
  if (keys.length === 0) return "–";
  return (
    <details>
      <summary className="cursor-pointer">{keys.length} field(s)</summary>
      <ul className="max-w-lg text-xs break-words whitespace-normal">{keys.map((k) => <li key={k}><strong>{k}</strong>: {before && after ? `${show(before[k])} → ${show(after[k])}` : show((after ?? before)?.[k])}</li>)}</ul>
    </details>
  );
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("admin");
  const page = Math.min(10_000, Math.max(1, Math.floor(Number((await searchParams).page)) || 1));
  const { rows, hasMore } = await withUser(user.id, (tx) => auditEntries(tx, page));
  return (
    <>
      <PageTitle title="Audit log" description="Changes by admins, managers and the system. Nobody can edit this log in the app." />
      <Section title={`Page ${page}`} action={<span className="flex gap-3">{page > 1 && <TextLink href={`?page=${page - 1}`}>Newer</TextLink>}{hasMore && <TextLink href={`?page=${page + 1}`}>Older</TextLink>}</span>}>
        <DataTable
          head={["Time", "Who", "Action", "What", "Changes"]} empty="Nothing has been recorded yet."
          rows={rows.map(({ entry: e, actor }) => ({
            key: e.id,
            cells: [formatDateTime(e.createdAt, user.timezone), actor ?? "System", e.action.replaceAll("_", " "), e.entity.replaceAll("_", " "), <Changes key="c" before={e.before as Row} after={e.after as Row} />],
          }))}
        />
      </Section>
    </>
  );
}
