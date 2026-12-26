"use client";

import { useSyncExternalStore } from "react";

export const CHECKED_OUT_NOTE = "checked-out";

const never = () => () => {};

/** After signing out: when the user checked out and how long they worked. */
export function CheckedOutNote() {
  const note = useSyncExternalStore(never, () => sessionStorage.getItem(CHECKED_OUT_NOTE), () => null);
  if (!note) return null;
  return <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{note}</p>;
}
