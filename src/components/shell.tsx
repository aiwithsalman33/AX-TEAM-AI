import Link from "next/link";
import type { ReactNode } from "react";
import type { CurrentUser } from "@/lib/session";
import { Logo } from "./logo";
import { Sidebar, TabBar } from "./nav-links";
import { SignOutButton } from "./sign-out-button";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();

function Account({ user }: { user: CurrentUser }) {
  return (
    <Link href="/profile" className="flex min-w-0 items-center gap-2.5 rounded-xl p-1 hover:bg-muted">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">{initials(user.name)}</span>
      <span className="min-w-0 text-left">
        <span className="block truncate text-sm font-medium">{user.name}</span>
        <span className="block text-xs text-muted-foreground capitalize max-lg:hidden">{user.role}</span>
      </span>
    </Link>
  );
}

export function Shell({ user, checkedIn = false, children }: { user: CurrentUser; checkedIn?: boolean; children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 flex h-dvh flex-col gap-6 overflow-y-auto border-r bg-background p-4 max-lg:hidden">
        <Link href={`/${user.role}`} className="px-1 pt-1"><Logo /></Link>
        <Sidebar role={user.role} />
        <div className="mt-auto grid gap-3 border-t pt-4"><Account user={user} /><SignOutButton checkedIn={checkedIn} /></div>
      </aside>
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b bg-background px-4 py-2 lg:hidden">
        <Account user={user} />
        <SignOutButton checkedIn={checkedIn} />
      </header>
      <main className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] content-start gap-5 px-4 pt-5 pb-28 lg:px-8 lg:py-8">{children}</main>
      <TabBar role={user.role} />
    </div>
  );
}
