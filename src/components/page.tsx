import { ArrowLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function PageTitle({ title, description, back, children }: { title: string; description?: ReactNode; back?: { href: string; label: string }; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1">
      <div className="min-w-0">
        {back && <Link href={back.href} prefetch={false} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />{back.label}</Link>}
        <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
        {description && <div className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Section({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle><h2>{title}</h2></CardTitle>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const ICON_TONES = { main: "text-primary", green: "text-emerald-600 dark:text-emerald-400", amber: "text-amber-600 dark:text-amber-400", blue: "text-sky-600 dark:text-sky-400", red: "text-red-600 dark:text-red-400" };

export function Stat({ label, value, hint, icon: Icon, tone = "main" }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon; tone?: keyof typeof ICON_TONES }) {
  return (
    <div className="bg-card p-4 lg:px-5">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">{Icon && <Icon className={`size-4 shrink-0 ${ICON_TONES[tone]}`} aria-hidden />}{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Figures side by side in one panel, divided by thin lines. */
export const StatGrid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md bg-border ring-1 ring-border md:grid-cols-4">{children}</div>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;

const NOTICE = {
  warn: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100",
  info: "border-primary/30 bg-accent text-foreground",
};
export const Notice = ({ tone = "info", role, children }: { tone?: keyof typeof NOTICE; role?: "alert" | "status"; children: ReactNode }) => (
  <div role={role} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-sm ${NOTICE[tone]}`}>{children}</div>
);

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <span className="flex items-center gap-3">
      <span role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-border">
        <span className={`block h-full rounded-full ${percent === 100 ? "bg-emerald-500" : "bg-primary"}`} style={{ width: `${percent}%` }} />
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">{percent}%</span>
    </span>
  );
}

/** Links that switch between views of the same page. */
export const Tabs = ({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) => (
  <nav aria-label={label} className="flex gap-5 overflow-x-auto border-b">
    {items.map((i) => (
      <Link key={i.href} href={i.href} prefetch={false} aria-current={i.active ? "page" : undefined} className={`-mb-px border-b-2 pb-2.5 text-sm whitespace-nowrap ${i.active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{i.label}</Link>
    ))}
  </nav>
);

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
  good: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-300", warn: "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200",
  bad: "bg-red-100 text-red-900 dark:bg-red-500/15 dark:text-red-300", info: "bg-accent text-accent-foreground", muted: "bg-muted text-muted-foreground",
};
export const Tag = ({ tone = "muted", children }: { tone?: keyof typeof TONES; children: ReactNode }) => <Badge className={`rounded-sm font-semibold ${TONES[tone]}`}>{children}</Badge>;

const STATUS: Record<string, [string, keyof typeof TONES]> = {
  working: ["Working", "good"], on_break: ["On break", "warn"], checked_out: ["Checked out", "muted"], not_checked_in: ["Not checked in", "muted"],
  needs_correction: ["Needs correction", "bad"], on_leave: ["On leave", "info"],
  pending: ["Pending", "warn"], approved: ["Approved", "good"], rejected: ["Rejected", "bad"], cancelled: ["Cancelled", "muted"],
  backlog: ["Backlog", "muted"], todo: ["To do", "muted"], in_progress: ["In progress", "info"], in_review: ["In review", "warn"], completed: ["Done", "good"],
};
export function StatusTag({ value }: { value: string }) {
  const [label, tone] = STATUS[value] ?? [value, "muted"];
  return <Tag tone={tone}>{label}</Tag>;
}

// Not loaded ahead: a page full of links would otherwise make the server build every page behind them.
export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} prefetch={false} className="font-medium text-accent-foreground underline-offset-4 hover:underline">{children}</Link>;

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();

const AVATARS = ["bg-blue-700", "bg-teal-700", "bg-purple-700", "bg-orange-700", "bg-green-700", "bg-pink-700", "bg-slate-600"];
/** Initials on a colour that stays the same for a name. */
export const Avatar = ({ name, className = "size-8 text-xs" }: { name: string; className?: string }) => (
  <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${AVATARS[Array.from(name).reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 9973, 7) % AVATARS.length]} ${className}`}>{initials(name)}</span>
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
