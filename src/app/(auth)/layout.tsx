import { CalendarClock, ListTodo, Palmtree } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

const POINTS = [
  [CalendarClock, "Check in, take breaks and see your hours"],
  [ListTodo, "Know what to work on and when it is due"],
  [Palmtree, "Apply for leave and follow the decision"],
] as const;

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="flex flex-col justify-between bg-linear-to-br from-violet-200 via-violet-100 to-white p-10 max-lg:hidden">
        <Logo />
        <div className="max-w-md">
          <p className="text-4xl leading-tight font-semibold tracking-tight">Your team&apos;s day, in one place.</p>
          <ul className="mt-8 grid gap-4">
            {POINTS.map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-white text-primary"><Icon className="size-5" aria-hidden /></span>{text}</li>
            ))}
          </ul>
        </div>
        <span />
      </aside>
      <main className="grid place-content-center gap-6 p-4 [grid-template-columns:minmax(0,24rem)]">
        <div className="lg:hidden"><Logo /></div>
        {children}
      </main>
    </div>
  );
}
