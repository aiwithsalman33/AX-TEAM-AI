import Link from "next/link";
import type { ReactNode } from "react";
import { withUser } from "@/db/client";
import { CheckInReminder } from "@/features/attendance/check-in-reminder";
import { workState } from "@/features/attendance/service";
import { type CurrentUser, requireUser, type Role } from "@/lib/session";
import { Logo } from "./logo";
import { Sidebar, TabBar } from "./nav-links";
import { Avatar } from "./page";
import { SignOutButton } from "./sign-out-button";

function Account({ user }: { user: CurrentUser }) {
  return (
    <Link href="/profile" className="flex min-w-0 items-center gap-2.5 rounded-xl p-1 hover:bg-muted">
      <Avatar name={user.name} />
      <span className="min-w-0 text-left">
        <span className="block truncate text-sm font-medium">{user.name}</span>
        <span className="block text-xs text-muted-foreground capitalize max-lg:hidden">{user.role}</span>
      </span>
    </Link>
  );
}

/** The frame around every page. Admins do not check in. */
export async function Shell({ role, children }: { role?: Role; children: ReactNode }) {
  const user = await requireUser(...(role ? [role] : []));
  const work = user.role === "admin" ? null : await withUser(user.id, (tx) => workState(tx, user.id));
  const checkedInAt = work?.checkedInAt ?? null;
  return (
    <div className="min-h-dvh bg-muted/40 lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 flex h-dvh flex-col gap-6 overflow-y-auto border-r bg-background p-4 max-lg:hidden">
        <Link href={`/${user.role}`} className="px-1 pt-1"><Logo /></Link>
        <Sidebar role={user.role} />
        <div className="mt-auto grid gap-3 border-t pt-4"><Account user={user} /><SignOutButton checkedInAt={checkedInAt} /></div>
      </aside>
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b bg-background px-4 py-2 lg:hidden">
        <Account user={user} />
        <SignOutButton checkedInAt={checkedInAt} />
      </header>
      <main className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] content-start gap-5 px-4 pt-5 pb-28 lg:px-8 lg:py-8">
        {work?.remind && <CheckInReminder home={`/${user.role}`} />}
        {children}
      </main>
      <TabBar role={user.role} />
    </div>
  );
}
