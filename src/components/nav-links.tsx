"use client";

import {
  BookOpen, Building2, CalendarClock, ChartColumn, Clock, Ellipsis, FolderKanban, House, ListTodo, type LucideIcon, Palmtree, ScrollText, Settings, SlidersHorizontal, Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "cn";
import type { Role } from "@/lib/session";

type Item = { path: string; label: string; icon: LucideIcon; short?: string };
type Group = { title?: string; items: Item[] };
/** Requests waiting for the user, by path. */
export type Waiting = Record<string, number>;

const HOME: Item = { path: "", label: "Dashboard", icon: House, short: "Home" };
const ATTENDANCE: Item = { path: "/attendance", label: "Attendance", icon: CalendarClock };
const LEAVE: Item = { path: "/leave", label: "Leave", icon: Palmtree };
const PROJECTS: Item = { path: "/projects", label: "Projects", icon: FolderKanban };
const TASKS: Item = { path: "/tasks", label: "Tasks", icon: ListTodo };
const REPORTS: Item = { path: "/reports", label: "Reports", icon: ChartColumn };

const NAV: Record<Role, Group[]> = {
  admin: [
    { items: [HOME] },
    { title: "People", items: [{ path: "/organisation", label: "Departments and teams", icon: Building2, short: "Teams" }, { path: "/users", label: "Users", icon: Users }, ATTENDANCE, LEAVE] },
    { title: "Work", items: [PROJECTS, TASKS, REPORTS] },
    { title: "Admin", items: [{ path: "/settings", label: "Company settings", icon: SlidersHorizontal }, { path: "/audit", label: "Audit log", icon: ScrollText }] },
  ],
  manager: [
    { items: [HOME] },
    { title: "Team", items: [{ path: "/team", label: "My team", icon: Users }, ATTENDANCE, LEAVE] },
    { title: "Work", items: [PROJECTS, TASKS, REPORTS] },
    { title: "Me", items: [{ path: "/my-work", label: "My own work", icon: Clock }] },
  ],
  employee: [
    { items: [{ ...HOME, label: "Today" }] },
    { title: "Work", items: [{ ...TASKS, label: "My tasks" }, PROJECTS] },
    { title: "Me", items: [ATTENDANCE, LEAVE, REPORTS] },
  ],
};
const COMMON: Item[] = [{ path: "/guide", label: "Guide", icon: BookOpen }, { path: "/settings", label: "Settings", icon: Settings }];

// The links do not load pages ahead: that would run every page's queries on each visit.
function NavLink({ item, href, count = 0, exact = false }: { item: Item; href: string; count?: number; exact?: boolean }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname.startsWith(href);
  const Icon = item.icon;
  return (
    <Link
      href={href} prefetch={false} aria-current={active ? "page" : undefined} data-tour={href}
      className={cn("flex items-center gap-3 rounded-sm px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", active && "bg-accent font-medium text-accent-foreground hover:bg-accent hover:text-accent-foreground")}
    >
      <Icon className="size-4.5 shrink-0" aria-hidden /><span className="flex-1">{item.label}</span>
      {count > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums"><span className="sr-only">waiting: </span>{count}</span>}
    </Link>
  );
}

export function Sidebar({ role, waiting }: { role: Role; waiting: Waiting }) {
  return (
    <nav aria-label="Main" className="grid gap-5">
      {NAV[role].map((group, i) => (
        <div key={i} className="grid gap-0.5">
          {group.title && <p className="px-3 pb-1 text-xs font-semibold text-muted-foreground">{group.title}</p>}
          {group.items.map((item) => <NavLink key={item.path} item={item} href={`/${role}${item.path}`} count={waiting[item.path]} exact={item.path === ""} />)}
        </div>
      ))}
      <div className="grid gap-0.5 border-t pt-4">{COMMON.map((item) => <NavLink key={item.path} item={item} href={item.path} />)}</div>
    </nav>
  );
}

const PHONE: Record<Role, string[]> = { admin: ["", "/organisation", "/leave", "/tasks"], manager: ["", "/team", "/leave", "/tasks"], employee: ["", "/tasks", "/attendance", "/leave"] };

/** On a phone: the four most used pages, and a menu with the rest. */
export function TabBar({ role, waiting }: { role: Role; waiting: Waiting }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const items = NAV[role].flatMap((g) => g.items);
  const cell = "grid flex-1 justify-items-center gap-1 py-2.5 text-center text-xs leading-none text-muted-foreground";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 flex border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
      {PHONE[role].map((path) => {
        const { icon: Icon, label, short } = items.find((i) => i.path === path)!;
        const href = `/${role}${path}`;
        const active = path ? pathname.startsWith(href) : pathname === href;
        return (
          <Link key={path} href={href} prefetch={false} aria-current={active ? "page" : undefined} data-tour={href} className={cn(cell, active && "font-medium text-accent-foreground")}>
            <span className="relative"><Icon className="size-5" aria-hidden />{(waiting[path] ?? 0) > 0 && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-primary" />}</span>
            {short ?? label}
          </Link>
        );
      })}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger className={cell}><Ellipsis className="size-5" aria-hidden />More</DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>All pages</DialogTitle><DialogDescription className="sr-only">Choose a page</DialogDescription></DialogHeader>
          <div onClick={(e) => { if ((e.target as Element).closest("a")) setOpen(false); }}><Sidebar role={role} waiting={waiting} /></div>
        </DialogContent>
      </Dialog>
    </nav>
  );
}
