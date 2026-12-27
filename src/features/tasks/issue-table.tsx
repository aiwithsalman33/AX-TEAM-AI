import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import { Avatar, Empty, Tag } from "@/components/page";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusSelect, TimerButton } from "./controls";
import { PriorityIcon, StageCount, TimeSpent, TypeIcon } from "./issue";
import type { TaskSort } from "./service";
import type { Issue } from "./workflow";

type Sorting = { by?: TaskSort; descending: boolean; href: (by: TaskSort, descending: boolean) => string };
const COLUMNS: [string, TaskSort?][] = [["Key", "key"], ["Title", "title"], ["Status", "status"], ["Assignee", "assignee"], ["Priority", "priority"], ["Due", "due"], ["Project"], ["Stages"], ["Time"]];

/** Tasks as rows. With `sorting`, the column heads are links that sort. */
export function IssueTable({ issues, base, empty = "There are no tasks.", sorting }: { issues: Issue[]; base: string; empty?: string; sorting?: Sorting }) {
  if (issues.length === 0) return <Empty>{empty}</Empty>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {COLUMNS.map(([label, by]) => {
            const active = by !== undefined && sorting?.by === by;
            const Arrow = sorting?.descending ? ArrowDown : ArrowUp;
            return (
              <TableHead key={label} aria-sort={active ? (sorting!.descending ? "descending" : "ascending") : undefined}>
                {sorting && by ? <Link href={sorting.href(by, active && !sorting.descending)} prefetch={false} className={`inline-flex items-center gap-1 hover:text-foreground ${active ? "text-foreground" : ""}`}>{label}{active && <Arrow className="size-3" aria-hidden />}</Link> : label}
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        {issues.map((i) => (
          <TableRow key={i.id} className="hover:bg-muted/60">
            <TableCell><span className="flex items-center gap-2"><TypeIcon type={i.type} /><Link href={`${base}/tasks/${i.id}`} prefetch={false} className={`text-xs font-medium text-muted-foreground hover:underline ${i.status === "completed" ? "line-through" : ""}`}>{i.key}</Link></span></TableCell>
            <TableCell className="min-w-48 whitespace-normal"><Link href={`${base}/tasks/${i.id}`} prefetch={false} className="break-words hover:text-accent-foreground hover:underline">{i.title}</Link></TableCell>
            <TableCell><StatusSelect issue={i} /></TableCell>
            <TableCell>{i.assignee ? <span className="flex items-center gap-2"><Avatar name={i.assignee} className="size-6 text-[0.625rem]" />{i.assignee}</span> : <span className="text-muted-foreground">Unassigned</span>}</TableCell>
            <TableCell><PriorityIcon priority={i.priority} label /></TableCell>
            <TableCell><span className="flex items-center gap-1.5">{i.due?.replace(/,? \d{4}$/, "") ?? "–"}{i.overdue && <Tag tone="bad">Overdue</Tag>}</span></TableCell>
            <TableCell><span className="block max-w-40 truncate">{i.project ?? "–"}</span></TableCell>
            <TableCell>{i.stages > 0 ? <StageCount issue={i} /> : "–"}</TableCell>
            <TableCell><span className="flex items-center gap-2"><TimeSpent ms={i.ms} running={i.running} compact /><TimerButton issue={i} /></span></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
