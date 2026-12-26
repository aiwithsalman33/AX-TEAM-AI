import Link from "next/link";
import type { ReactNode } from "react";
import type { CurrentUser, Role } from "@/lib/session";
import { NavLinks } from "./nav-links";
import { SignOutButton } from "./sign-out-button";

const NAV: Record<Role, [string, string][]> = {
  admin: [
    ["/admin", "Dashboard"], ["/admin/organisation", "Departments and teams"], ["/admin/users", "Users"], ["/admin/attendance", "Attendance"],
    ["/admin/leave", "Leave"], ["/admin/tasks", "Tasks"], ["/admin/reports", "Reports"], ["/admin/settings", "Settings"], ["/admin/audit", "Audit log"],
  ],
  manager: [
    ["/manager", "Dashboard"], ["/manager/attendance", "Attendance"], ["/manager/leave", "Leave"], ["/manager/tasks", "Tasks"], ["/manager/reports", "Reports"],
  ],
  employee: [
    ["/employee", "Today"], ["/employee/tasks", "My tasks"], ["/employee/attendance", "Attendance"], ["/employee/leave", "Leave"], ["/employee/reports", "Reports"],
  ],
};

export function Shell({ user, checkedIn = false, children }: { user: CurrentUser; checkedIn?: boolean; children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2">
          <Link href={`/${user.role}`} className="font-semibold">Team management</Link>
          <div className="flex items-center gap-2">
            <Link href="/profile" className="max-w-36 truncate text-sm text-muted-foreground hover:text-foreground sm:max-w-none">{user.name}</Link>
            <SignOutButton checkedIn={checkedIn} />
          </div>
        </div>
        <NavLinks links={NAV[user.role]} />
      </header>
      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-5">{children}</main>
    </div>
  );
}
