"use client";

import { usePathname } from "next/navigation";
import { ActionButton } from "@/components/action-form";
import { checkInAction } from "./actions";

/** Stays on every page until the user checks in. The first page has the work timer instead. */
export function CheckInReminder({ home }: { home: string }) {
  if (usePathname() === home) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      You have not checked in today.
      <ActionButton action={checkInAction} size="sm">Check in</ActionButton>
    </div>
  );
}
