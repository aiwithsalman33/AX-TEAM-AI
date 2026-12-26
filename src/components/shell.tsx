import Link from "next/link";
import type { ReactNode } from "react";
import { withUser } from "@/db/client";
import { CheckInReminder } from "@/features/attendance/check-in-reminder";
import { workState } from "@/features/attendance/service";
import { waitingFor } from "@/features/leave/service";
import { Tour } from "@/features/guide/tour";
import { type CurrentUser, requireUser, type Role } from "@/lib/session";
import { AutoRefresh } from "./auto-refresh";
import { Logo } from "./logo";
import { Sidebar, TabBar } from "./nav-links";
import { Avatar } from "./page";
import { SignOutButton } from "./sign-out-button";
import { ThemeToggle } from "./theme";

const Account = ({ user }: { user: CurrentUser }) => (
  <Link href="/settings" prefetch={false} data-tour="account" className="flex min-w-0 items-center gap-2.5 rounded-lg p-1 hover:bg-muted">
    <Avatar name={user.name} className="size-8 text-xs" />
    <span className="min-w-0 text-left max-sm:hidden">
      <span className="block truncate text-sm leading-tight font-medium">{user.name}</span>
      <span className="block text-xs text-muted-foreground capitalize">{user.role}</span>
    </span>
  </Link>
);

/** The frame around every page. Admins do not check in. */
export async function Shell({ role, children }: { role?: Role; children: ReactNode }) {
  const user = await requireUser(...(role ? [role] : []));
  const { work, waiting } = await withUser(user.id, async (tx) => ({
    work: user.role === "admin" ? null : await workState(tx, user.id), waiting: user.role === "employee" ? {} : await waitingFor(tx, user),
  }));
  const checkedInAt = work?.checkedInAt ?? null;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <AutoRefresh />
      <aside className="sticky top-0 flex h-dvh flex-col gap-7 overflow-y-auto border-r bg-card px-3 py-5 max-lg:hidden">
        <Link href={`/${user.role}`} prefetch={false} className="px-3"><Logo /></Link>
        <Sidebar role={user.role} waiting={waiting} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-15 items-center justify-between gap-3 border-b bg-card px-4 lg:px-8">
          <Link href={`/${user.role}`} prefetch={false} className="lg:hidden"><Logo className="h-6" /></Link>
          <p className="text-sm text-muted-foreground max-lg:hidden">
            {work && (checkedInAt ? <>Checked in at <span className="font-medium text-foreground">{checkedInAt}</span></> : work.checkedOutAt ? <>Checked out at <span className="font-medium text-foreground">{work.checkedOutAt}</span></> : "Not checked in")}
          </p>
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Account user={user} />
            <SignOutButton checkedInAt={checkedInAt} />
          </div>
        </header>
        <main className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 pt-6 pb-28 lg:px-8 lg:pt-8 lg:pb-12">
          {work?.remind && <CheckInReminder home={`/${user.role}`} />}
          {children}
        </main>
      </div>
      <TabBar role={user.role} waiting={waiting} />
      <Tour role={user.role} auto={user.tourDoneAt === null} />
    </div>
  );
}
