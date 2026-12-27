import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { withUser } from "@/db/client";
import { CheckInReminder } from "@/features/attendance/check-in-reminder";
import { workState } from "@/features/attendance/service";
import { waitingFor } from "@/features/leave/service";
import { Tour } from "@/features/guide/tour";
import { countToReview } from "@/features/tasks/service";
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
    work: user.role === "admin" ? null : await workState(tx, user.id), waiting: user.role === "employee" ? {} : { ...(await waitingFor(tx, user)), "/tasks": await countToReview(tx, user) },
  }));
  const checkedInAt = work?.checkedInAt ?? null;
  return (
    <div className="min-h-dvh">
      <AutoRefresh />
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card px-4">
        <Link href={`/${user.role}`} prefetch={false} className="shrink-0 lg:w-52 lg:px-2"><Logo className="h-6" /></Link>
        <Form action={`/${user.role}/tasks`} prefetch={false} role="search" className="relative w-full max-w-md max-md:hidden">
          <input type="hidden" name="view" value="list" />
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" name="q" aria-label="Find a task" placeholder="Find a task" maxLength={100} className="h-8 w-full rounded-md border border-input bg-card pr-3 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50" />
        </Form>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          {work && <p className="mr-2 text-sm whitespace-nowrap text-muted-foreground max-lg:hidden">
            {checkedInAt ? <>Checked in at <span className="font-medium text-foreground">{checkedInAt}</span></> : work.checkedOutAt ? <>Checked out at <span className="font-medium text-foreground">{work.checkedOutAt}</span></> : "Not checked in"}
          </p>}
          <ThemeToggle />
          <Account user={user} />
          <SignOutButton checkedInAt={checkedInAt} />
        </div>
      </header>
      <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="sticky top-14 h-[calc(100dvh-3.5rem)] overflow-y-auto border-r bg-card px-3 py-4 max-lg:hidden">
          <Sidebar role={user.role} waiting={waiting} />
        </aside>
        <main className="mx-auto grid w-full max-w-[100rem] min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5 px-4 pt-5 pb-28 lg:px-8 lg:pt-6 lg:pb-12">
          {work?.remind && <CheckInReminder home={`/${user.role}`} />}
          {children}
        </main>
      </div>
      <TabBar role={user.role} waiting={waiting} />
      <Tour role={user.role} auto={user.tourDoneAt === null} />
    </div>
  );
}
