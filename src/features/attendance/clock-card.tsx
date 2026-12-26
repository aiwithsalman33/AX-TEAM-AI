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
export function ClockCard({ status, workedMs, breakMs, loadedAt }: { status: WorkStatus; workedMs: number; breakMs: number; loadedAt: string }) {
  const working = status === "working";
  const onBreak = status === "on_break";
  const elapsed = useElapsed(working || onBreak, `${loadedAt}${status}`);
  const next = NEXT[working ? "working" : onBreak ? "on_break" : "idle"];
  return (
    <section aria-label="Work timer" className="grid justify-items-center gap-4 rounded-xl border bg-card p-6 text-center">
      <StatusTag value={status} />
      <div>
        <p className="text-5xl font-semibold tabular-nums" role="timer" aria-label="Worked today">{clock(workedMs + (working ? elapsed : 0))}</p>
        <p className="mt-1 text-sm text-muted-foreground">Worked today. Breaks: <span className="tabular-nums">{clock(breakMs + (onBreak ? elapsed : 0))}</span></p>
      </div>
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
