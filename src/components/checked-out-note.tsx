"use client";

import { useSyncExternalStore } from "react";

import { Notice } from "./page";

export const CHECKED_OUT_NOTE = "checked-out";

const never = () => () => {};

/** After signing out: when the user checked out and how long they worked. */
export function CheckedOutNote() {
  const note = useSyncExternalStore(never, () => sessionStorage.getItem(CHECKED_OUT_NOTE), () => null);
  if (!note) return null;
  return <div className="mb-4"><Notice role="status">{note}</Notice></div>;
}
