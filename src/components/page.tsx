import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function PageTitle({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle><h2>{title}</h2></CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const ICON_TONES = { violet: "bg-accent text-primary", green: "bg-emerald-100 text-emerald-700", amber: "bg-amber-100 text-amber-700", blue: "bg-sky-100 text-sky-700", red: "bg-red-100 text-red-700" };

export function Stat({ label, value, hint, icon: Icon, tone = "violet" }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon; tone?: keyof typeof ICON_TONES }) {
  return (
    <div className="flex items-start justify-between gap-2 rounded-2xl border bg-card p-4 shadow-sm shadow-primary/5">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {Icon && <span className={`grid size-10 shrink-0 place-items-center rounded-xl max-sm:hidden ${ICON_TONES[tone]}`}><Icon className="size-5" aria-hidden /></span>}
    </div>
  );
}

export const StatGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>;

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;

/** Scrolls sideways on a phone. */
export function DataTable({ head, rows, empty }: { head: string[]; rows: { key: string; cells: ReactNode[] }[]; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <Table>
      <TableHeader><TableRow>{head.map((h, i) => <TableHead key={i}>{h || <span className="sr-only">Actions</span>}</TableHead>)}</TableRow></TableHeader>
      <TableBody>
        {rows.map((row) => <TableRow key={row.key}>{row.cells.map((cell, i) => <TableCell key={i}>{cell}</TableCell>)}</TableRow>)}
      </TableBody>
    </Table>
  );
}

const TONES = {
  good: "bg-emerald-100 text-emerald-900", warn: "bg-amber-100 text-amber-900", bad: "bg-red-100 text-red-900",
  info: "bg-violet-100 text-violet-900", muted: "bg-slate-100 text-slate-700",
};
export const Tag = ({ tone = "muted", children }: { tone?: keyof typeof TONES; children: ReactNode }) => <Badge className={TONES[tone]}>{children}</Badge>;

const STATUS: Record<string, [string, keyof typeof TONES]> = {
  working: ["Working", "good"], on_break: ["On break", "warn"], checked_out: ["Checked out", "muted"], not_checked_in: ["Not checked in", "muted"],
  needs_correction: ["Needs correction", "bad"], on_leave: ["On leave", "info"],
  pending: ["Pending", "warn"], approved: ["Approved", "good"], rejected: ["Rejected", "bad"], cancelled: ["Cancelled", "muted"],
  todo: ["To do", "muted"], in_progress: ["In progress", "info"], completed: ["Completed", "good"],
  low: ["Low", "muted"], medium: ["Medium", "info"], high: ["High", "warn"], urgent: ["Urgent", "bad"],
};
export function StatusTag({ value }: { value: string }) {
  const [label, tone] = STATUS[value] ?? [value, "muted"];
  return <Tag tone={tone}>{label}</Tag>;
}

// Not loaded ahead: a page full of links would otherwise make the server build every page behind them.
export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} prefetch={false} className="font-medium text-accent-foreground underline-offset-4 hover:underline">{children}</Link>;

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();

export const Avatar = ({ name, className = "size-9 text-xs" }: { name: string; className?: string }) => (
  <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-accent font-semibold text-accent-foreground ${className}`}>{initials(name)}</span>
);

/** A name with initials, a second line, and a link to the person's details. */
export const Person = ({ name, detail, href }: { name: string; detail?: ReactNode; href?: string }) => (
  <span className="flex items-center gap-2.5">
    <Avatar name={name} />
    <span className="min-w-0">
      <span className="block font-medium">{href ? <TextLink href={href}>{name}</TextLink> : name}</span>
      {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
    </span>
  </span>
);
