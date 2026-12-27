"use client";

import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/page";
import { StatusSelect, TimerButton } from "./controls";
import { PriorityIcon, StageCount, TimeSpent, TypeIcon } from "./issue";
import type { Issue, TaskStatus } from "./workflow";

export function IssueCard({ issue, base, onMove, onDragStart, onDragEnd, dragging = false }: {
  issue: Issue; base: string; onMove?: (to: TaskStatus) => void; onDragStart?: () => void; onDragEnd?: () => void; dragging?: boolean;
}) {
  return (
    <article
      draggable={onDragStart !== undefined}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", issue.key); onDragStart?.(); }} onDragEnd={onDragEnd}
      className={`grid content-start gap-2.5 rounded-md border bg-card p-3 text-sm shadow-xs transition-colors hover:bg-muted/60 ${onDragStart ? "cursor-grab active:cursor-grabbing" : ""} ${dragging ? "opacity-40" : ""}`}
    >
      <h3 className="leading-snug break-words"><Link href={`${base}/tasks/${issue.id}`} prefetch={false} draggable={false} className="hover:underline">{issue.title}</Link></h3>
      {(issue.project || issue.due) && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {issue.project && <span className="max-w-full truncate rounded-sm bg-accent px-1.5 py-0.5 font-medium text-accent-foreground">{issue.project}</span>}
          {issue.due && <span className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 ${issue.overdue ? "border-destructive/50 text-destructive" : "text-muted-foreground"}`}><CalendarDays className="size-3" aria-hidden /><span className="sr-only">Due </span>{issue.due.replace(/,? \d{4}$/, "")}{issue.overdue && <span className="font-medium">Overdue</span>}</span>}
        </div>
      )}
      <div className="flex items-center gap-2">
        <TypeIcon type={issue.type} /><span className="text-xs font-medium text-muted-foreground">{issue.key}</span><PriorityIcon priority={issue.priority} />
        <span className="ml-auto flex items-center gap-2"><StageCount issue={issue} /><Assignee name={issue.assignee} /></span>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t pt-2.5">
        <StatusSelect issue={issue} onMove={onMove} /><TimerButton issue={issue} /><span className="ml-auto"><TimeSpent ms={issue.ms} running={issue.running} compact /></span>
      </div>
    </article>
  );
}

const Assignee = ({ name }: { name: string | null }) => (
  <span title={name ?? "Unassigned"} className="inline-flex">
    {name ? <Avatar name={name} className="size-6 text-[0.625rem]" /> : <span aria-hidden className="size-6 rounded-full border border-dashed border-input" />}<span className="sr-only">{name ?? "Unassigned"}</span>
  </span>
);
