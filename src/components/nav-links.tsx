"use client";

import { Building2, CalendarClock, ChartColumn, Clock, House, ListTodo, type LucideIcon, Palmtree, ScrollText, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";
import type { Role } from "@/lib/session";

type Item = { path: string; label: string; icon: LucideIcon };

const ATTENDANCE: Item = { path: "/attendance", label: "Attendance", icon: CalendarClock };
const LEAVE: Item = { path: "/leave", label: "Leave", icon: Palmtree };
const TASKS: Item = { path: "/tasks", label: "Tasks", icon: ListTodo };
const REPORTS: Item = { path: "/reports", label: "Reports", icon: ChartColumn };

const NAV: Record<Role, Item[]> = {
  admin: [
    { path: "", label: "Dashboard", icon: House }, { path: "/organisation", label: "Departments and teams", icon: Building2 },
    { path: "/users", label: "Users", icon: Users }, ATTENDANCE, LEAVE, TASKS, REPORTS,
    { path: "/settings", label: "Settings", icon: Settings }, { path: "/audit", label: "Audit log", icon: ScrollText },
  ],
  manager: [
    { path: "", label: "Dashboard", icon: House }, { path: "/team", label: "My team", icon: Users }, TASKS, ATTENDANCE, LEAVE, REPORTS,
    { path: "/my-work", label: "My own work", icon: Clock },
  ],
  employee: [{ path: "", label: "Today", icon: Clock }, { ...TASKS, label: "My tasks" }, ATTENDANCE, LEAVE, REPORTS],
};

// The links do not load pages ahead: that would run every page's queries on each visit.
function useItems(role: Role) {
  const pathname = usePathname();
  return NAV[role].map((item) => {
    const href = `/${role}${item.path}`;
    return { ...item, href, active: item.path ? pathname.startsWith(href) : pathname === href };
  });
}

export function Sidebar({ role }: { role: Role }) {
  return (
    <nav aria-label="Main" className="grid gap-1">
      {useItems(role).map(({ href, label, icon: Icon, active }) => (
        <Link
          key={href} href={href} prefetch={false} aria-current={active ? "page" : undefined}
          className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", active && "bg-accent font-medium text-accent-foreground hover:bg-accent hover:text-accent-foreground")}
        >
          <Icon className="size-5 shrink-0" aria-hidden />{label}
        </Link>
      ))}
    </nav>
  );
}

/** A tab bar at the bottom of a phone. The admin has more pages, so it scrolls sideways. */
export function TabBar({ role }: { role: Role }) {
  const items = useItems(role);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 flex overflow-x-auto border-t bg-background px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
      {items.map(({ href, label, icon: Icon, active }) => (
        <Link
          key={href} href={href} prefetch={false} aria-current={active ? "page" : undefined}
          className={cn("grid min-w-18 flex-1 justify-items-center gap-0.5 px-1 py-2 text-center text-[0.68rem] leading-tight text-muted-foreground", active && "font-medium text-primary")}
        >
          <span className={cn("grid h-7 w-12 place-items-center rounded-full", active && "bg-accent")}><Icon className="size-5" aria-hidden /></span>
          {label === "Departments and teams" ? "Teams" : label}
        </Link>
      ))}
    </nav>
  );
}
