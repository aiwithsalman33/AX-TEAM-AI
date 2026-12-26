import { CalendarClock, ListTodo, Palmtree } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

const POINTS = [
  [CalendarClock, "Check in, take breaks and see your hours"],
  [ListTodo, "Follow projects, stages and the time spent on each task"],
  [Palmtree, "Apply for leave and follow the decision"],
] as const;

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="flex flex-col justify-between border-r bg-card p-12 max-lg:hidden">
        <Logo className="h-9 self-start" />
        <div className="max-w-md">
          <p className="text-3xl leading-snug font-semibold tracking-tight">Your team&apos;s day, in one place.</p>
          <ul className="mt-8 grid gap-4 text-muted-foreground">
            {POINTS.map(([Icon, text]) => <li key={text} className="flex items-center gap-3"><Icon className="size-5 text-primary dark:text-accent-foreground" aria-hidden />{text}</li>)}
          </ul>
        </div>
        <span />
      </aside>
      <main className="grid content-center justify-center gap-6 p-4 [grid-template-columns:minmax(0,25rem)]">
        <div className="lg:hidden"><Logo className="h-8" /></div>
        {children}
      </main>
    </div>
  );
}
