"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { TextLink } from "@/components/page";
import { moveTask } from "./controls";
import { IssueCard } from "./issue-card";
import { BOARD, type Issue, STATUS_LABEL, type TaskStatus } from "./workflow";

/** Columns with cards that can be dragged. The menu on each card does the same by keyboard and touch. */
export function Board({ issues, totals, base, allHref }: { issues: Issue[]; totals: Record<string, number>; base: string; allHref: string }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [cards, place] = useOptimistic(issues, (now: Issue[], to: { id: string; status: TaskStatus }) => now.map((i) => (i.id === to.id ? { ...i, status: to.status, moves: [] } : i)));
  const [dragged, setDragged] = useState<Issue | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const shift = (status: TaskStatus) => cards.filter((c) => c.status === status).length - issues.filter((c) => c.status === status).length;

  const move = (id: string, status: TaskStatus) => start(async () => {
    place({ id, status });
    await moveTask(id, status, router.push);
  });

  return (
    // "relative" keeps the hidden texts for screen readers inside, or they would widen the page.
    <div className="relative overflow-x-auto pb-2">
      <div className="grid min-w-[58rem] grid-cols-4 items-stretch gap-3">
        {BOARD.map((status) => {
          const own = cards.filter((c) => c.status === status);
          const total = (totals[status] ?? 0) + shift(status);
          const allowed = dragged?.moves.includes(status) ?? false;
          return (
            <section
              key={status} aria-label={STATUS_LABEL[status]}
              onDragOver={(e) => { if (allowed) { e.preventDefault(); setOver(status); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged && allowed) move(dragged.id, status);
                setDragged(null);
                setOver(null);
              }}
              className={`flex min-h-80 flex-col gap-2 rounded-md bg-muted p-2 transition-colors ${allowed ? "outline-2 outline-dashed outline-primary/60" : ""} ${over === status && allowed ? "bg-accent" : ""} ${dragged && !allowed && dragged.status !== status ? "opacity-50" : ""}`}
            >
              <h2 className="flex items-center gap-2 px-1 py-1.5 text-xs font-semibold text-muted-foreground uppercase">{STATUS_LABEL[status]}<span className="rounded-sm bg-border px-1.5 text-foreground tabular-nums">{total}</span></h2>
              {own.map((issue) => (
                <IssueCard key={issue.id} issue={issue} base={base} onMove={(to) => move(issue.id, to)} dragging={dragged?.id === issue.id}
                  onDragStart={issue.moves.length > 0 ? () => setDragged(issue) : undefined} onDragEnd={() => { setDragged(null); setOver(null); }} />
              ))}
              {own.length === 0 && <p className="px-1 py-4 text-center text-xs text-muted-foreground">No tasks here.</p>}
              {total > own.length && <p className="px-1 py-1 text-sm"><TextLink href={allHref}>Show all {total}</TextLink></p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
