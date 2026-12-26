"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function SignOutButton({ checkedIn }: { checkedIn: boolean }) {
  const [pending, setPending] = useState(false);
  async function signOut() {
    if (checkedIn && !window.confirm("You are still checked in. Signing out does not check you out, and your work time keeps running. Sign out anyway?")) return;
    setPending(true);
    const response = await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
    // A full load, so no page cached for another user survives.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (response?.ok) window.location.assign("/login");
    else {
      setPending(false);
      toast.error("Signing out failed. Please try again.");
    }
  }
  return <Button variant="outline" size="sm" disabled={pending} onClick={signOut}>Sign out</Button>;
}
