"use client";

import { useEffect, useState } from "react";
import { ActionForm } from "@/components/action-form";
import { StatusTag } from "@/components/page";
import type { Action } from "@/lib/action";
import { checkInAction, checkOutAction, resumeAction, startBreakAction } from "./actions";
import type { WorkStatus } from "./summary";

function useElapsed(running: boolean, resetKey: string) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    // Measures time since the page data arrived. The browser's clock setting does not matter.
    const start = performance.now();
    const tick = () => setElapsed(running ? performance.now() - start : 0);
    tick();
    const timer = running ? setInterval(tick, 1000) : undefined;
    return () => clearInterval(timer);
  }, [running, resetKey]);
  return elapsed;
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
};

const NEXT: Record<"working" | "on_break" | "idle", { action: Action; label: string }> = {
  idle: { action: checkInAction, label: "Check in" },
  working: { action: startBreakAction, label: "Take break" },
  on_break: { action: resumeAction, label: "Resume" },
};

/** The timer is only a display. The server recalculates it from stored times on every load. */
export function ClockCard({ status, workedMs, breakMs, shiftMs, loadedAt, checkedInAt, checkedOutAt, compact = false }: {
  shiftMs: number; status: WorkStatus; workedMs: number; breakMs: number; loadedAt: string; checkedInAt: string | null; checkedOutAt: string | null; compact?: boolean;
}) {
  const working = status === "working";
  const onBreak = status === "on_break";
  const elapsed = useElapsed(working || onBreak, `${loadedAt}${status}`);
  const next = NEXT[working ? "working" : onBreak ? "on_break" : "idle"];
  const worked = workedMs + (working ? elapsed : 0);
  const paused = breakMs + (onBreak ? elapsed : 0);
  const progress = shiftMs > 0 ? Math.min(1, (worked + paused) / shiftMs) : 0;
  const times = checkedInAt && (
    <p className="text-sm text-muted-foreground">
      Checked in <span className="font-medium text-foreground">{checkedInAt}</span>
      {checkedOutAt && <>, checked out <span className="font-medium text-foreground">{checkedOutAt}</span></>}
    </p>
  );
  if (compact) {
    return (
      <section aria-label="Work timer" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-linear-to-r from-accent to-card p-5 shadow-sm shadow-primary/5">
        <div className="grid gap-1.5">
          <span className="flex flex-wrap items-center gap-3">
            <span className="text-3xl font-semibold tabular-nums" role="timer" aria-label="Worked today">{clock(worked)}</span><StatusTag value={status} />
          </span>
          {times || <p className="text-sm text-muted-foreground">Check in to start your day.</p>}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <ActionForm key={next.label} action={next.action} submit={next.label} size="lg" buttonClassName="h-11 px-6" className="grid gap-2" />
          {(working || onBreak) && <ActionForm action={checkOutAction} submit="Check out" variant="outline" size="lg" buttonClassName="h-11 px-6" className="grid gap-2" confirm="Check out and stop the timer?" />}
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Work timer" className="grid justify-items-center gap-5 rounded-3xl border bg-linear-to-b from-accent to-card p-6 text-center shadow-sm shadow-primary/5">
      <div className="relative grid size-64 place-items-center">
        <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r="46" pathLength={1} className="fill-card stroke-secondary" strokeWidth="6" />
          {progress > 0 && <circle cx="50" cy="50" r="46" pathLength={1} strokeDasharray={`${progress} 1`} strokeLinecap="round" className={onBreak ? "fill-none stroke-amber-400" : "fill-none stroke-primary"} strokeWidth="6" />}
        </svg>
        <div className="relative grid justify-items-center gap-1.5">
          <StatusTag value={status} />
          <p className="text-4xl font-semibold tabular-nums" role="timer" aria-label="Worked today">{clock(worked)}</p>
          <p className="text-xs text-muted-foreground">Worked today</p>
          <p className="text-xs text-muted-foreground">Breaks <span className="tabular-nums">{clock(paused)}</span></p>
        </div>
      </div>
      {times}
      <div className="grid w-full max-w-xs gap-2">
        <ActionForm key={next.label} action={next.action} submit={next.label} size="lg" buttonClassName="h-14 w-full text-lg" className="grid gap-2" />
        {(working || onBreak) && (
          <ActionForm action={checkOutAction} submit="Check out" variant="outline" size="lg" buttonClassName="h-11 w-full" className="grid gap-2" confirm="Check out and stop the timer?" />
        )}
      </div>
      {status === "checked_out" && <p className="text-sm text-muted-foreground">You can check in again. Today&apos;s sessions are added together.</p>}
    </section>
  );
}
