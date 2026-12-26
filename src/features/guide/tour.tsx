"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { finishTourAction } from "@/features/people/actions";
import type { Role } from "@/lib/session";
import { TOUR } from "./tour-steps";

type Box = { top: number; left: number; width: number; height: number };
const GAP = 8;
const CARD = 340;

/** The visible element for a step. The sidebar and the tab bar have the same links, and one of them is hidden. */
const find = (target?: string) =>
  target ? [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)].find((e) => e.offsetParent !== null || e.getClientRects().length > 0) : undefined;

/** Beside the element if there is room, else below or above it. */
function cardStyle(box: Box | null): CSSProperties {
  if (!box) return { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  const left = Math.min(Math.max(12, box.left), Math.max(12, innerWidth - CARD - 12));
  if (box.left + box.width + CARD + 24 < innerWidth) return { top: Math.min(Math.max(12, box.top), innerHeight - 240), left: box.left + box.width + 20 };
  if (box.top + box.height + 240 < innerHeight) return { top: box.top + box.height + 20, left };
  if (box.top > 240) return { bottom: innerHeight - box.top + 20, left };
  return { bottom: 20, left };
}

/** Starts by itself on the first page of a new user, and again with "?tour=1". */
export function Tour({ role, auto }: { role: Role; auto: boolean }) {
  const home = usePathname() === `/${role}`;
  const asked = useSearchParams().get("tour") === "1";
  const router = useRouter();
  const [closed, setClosed] = useState(false);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const open = home && (asked || (auto && !closed));
  const steps = TOUR[role];
  const step = steps[index]!;

  useEffect(() => {
    if (!open) return;
    find(step.target)?.scrollIntoView({ block: "center" });
    const measure = () => {
      const r = find(step.target)?.getBoundingClientRect();
      setBox(r ? { top: r.top - GAP, left: r.left - GAP, width: r.width + 2 * GAP, height: r.height + 2 * GAP } : null);
    };
    measure();
    card.current?.focus();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, step.target]);

  if (!open) return null;
  const finish = () => {
    setClosed(true);
    setIndex(0);
    if (asked) router.replace(`/${role}`);
    if (auto) void finishTourAction(null, new FormData()).catch(() => {});
  };
  const last = index === steps.length - 1;
  return (
    <div className="fixed inset-0 z-50" onKeyDown={(e) => {
      if (e.key === "Escape") finish();
      if (e.key === "Tab") { // keeps the keyboard inside the tour
        const buttons = [...card.current!.querySelectorAll("button")];
        const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
        if (document.activeElement === edge || document.activeElement === card.current) {
          e.preventDefault();
          (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
        }
      }
    }}>
      {box ? <div aria-hidden className="absolute rounded-xl shadow-[0_0_0_9999px_rgb(0_0_0/0.6)] ring-2 ring-white transition-all duration-200 motion-reduce:transition-none" style={box} /> : <div aria-hidden className="absolute inset-0 bg-black/60" />}
      <div ref={card} role="dialog" aria-modal="true" aria-label="Tour" tabIndex={-1} className="absolute w-[min(340px,calc(100vw-24px))] rounded-xl border bg-popover p-5 shadow-xl outline-none" style={cardStyle(box)}>
        <div aria-live="polite"><h2 className="text-base font-semibold">{step.title}</h2><p className="mt-1.5 text-sm text-muted-foreground">{step.text}</p></div>
        <div className="mt-5 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">{index + 1} of {steps.length}</span>
          <span className="flex gap-2">
            {!last && <Button variant="ghost" size="sm" onClick={finish}>Skip tour</Button>}
            {index > 0 && <Button variant="outline" size="sm" onClick={() => setIndex(index - 1)}>Back</Button>}
            <Button size="sm" onClick={() => (last ? finish() : setIndex(index + 1))}>{last ? "Finish" : "Next"}</Button>
          </span>
        </div>
      </div>
    </div>
  );
}
