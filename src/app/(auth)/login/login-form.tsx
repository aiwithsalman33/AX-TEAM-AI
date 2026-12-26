"use client";

import { type FormEvent, useState } from "react";
import { CHECKED_OUT_NOTE } from "@/components/checked-out-note";
import { Field } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/components/use-hydrated";

export function LoginForm() {
  const hydrated = useHydrated();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    }).catch(() => null);
    if (response?.ok) {
      sessionStorage.removeItem(CHECKED_OUT_NOTE);
      // A full load, so no page cached for another user survives.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
      return;
    }
    const body = (await response?.json().catch(() => null)) as { message?: string } | null;
    setPending(false);
    if (!response || response.status >= 500) setError("Signing in is not possible right now. Please try again.");
    else if (response.status === 429) setError(body?.message ?? "Too many attempts. Please wait and try again.");
    else if (response.status === 403) setError(body?.message ?? "You cannot sign in.");
    else setError("The email or password is not correct. If you just signed up, wait for your admin to approve you.");
  }

  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-4">
      <Field label="Email" name="email" type="email" autoComplete="username" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" size="lg" disabled={!hydrated || pending}>{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
