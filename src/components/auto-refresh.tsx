"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

/** Pages where nothing changes by itself, or where loading again is expensive. */
const STILL = /\/(reports|settings|audit|guide)/;

/** Reloads the page data every 30 seconds while the tab is visible, and when it becomes visible again. */
export function AutoRefresh() {
  const router = useRouter();
  const still = STILL.test(usePathname());
  useEffect(() => {
    if (still) return;
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, still]);
  return null;
}
