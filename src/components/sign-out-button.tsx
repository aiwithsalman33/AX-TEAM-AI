"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { checkOutAction } from "@/features/attendance/actions";
import { CHECKED_OUT_NOTE } from "./checked-out-note";

/** Signing out also checks out, so nobody's work time keeps running. */
export function SignOutButton({ checkedInAt }: { checkedInAt: string | null }) {
  const [pending, setPending] = useState(false);
  async function signOut() {
    setPending(true);
    try {
      if (checkedInAt) {
        const result = await checkOutAction(null, new FormData());
        if (result?.ok) sessionStorage.setItem(CHECKED_OUT_NOTE, result.message);
        // Already checked out in another tab or on another device.
        else if (result?.message !== "You are not checked in.") throw new Error(result?.message);
      }
      const response = await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error();
      // A full load, so no page cached for another user survives.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    } catch (error) {
      setPending(false);
      toast.error((error instanceof Error && error.message) || "Signing out failed. Please try again.");
    }
  }
  if (!checkedInAt) return <Button variant="outline" size="sm" disabled={pending} onClick={signOut}>Sign out</Button>;
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" size="sm">Sign out</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Check out and sign out?</DialogTitle>
          <DialogDescription>You checked in at {checkedInAt}. Signing out ends your work time now.</DialogDescription>
        </DialogHeader>
        <DialogFooter><Button disabled={pending} onClick={signOut}>Check out and sign out</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
