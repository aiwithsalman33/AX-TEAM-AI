"use client";

import { usePathname } from "next/navigation";
import { ActionButton } from "@/components/action-form";
import { Notice } from "@/components/page";
import { checkInAction } from "./actions";

/** Stays on every page until the user checks in. The first page has the work timer instead. */
export function CheckInReminder({ home }: { home: string }) {
  if (usePathname() === home) return null;
  return (
    <Notice tone="warn" role="status">
      You have not checked in today.
      <ActionButton action={checkInAction} size="sm">Check in</ActionButton>
    </Notice>
  );
}
