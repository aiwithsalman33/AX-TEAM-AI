"use client";

import { type FormEvent, useState, useTransition } from "react";
import { Field } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/components/use-hydrated";
import { requestSignupAction } from "@/features/people/signup-action";

export function SignupForm() {
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    start(async () => {
      const result = await requestSignupAction(null, data).catch(() => null);
      setSent(result?.ok ?? false);
      setError(result?.ok ? null : (result?.message ?? "The server could not be reached. Please try again."));
    });
  }

  if (sent) return <p role="status" className="text-sm">Your request was sent. You can sign in with your email and password as soon as your admin approves it.</p>;
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-4">
      <Field label="Full name" name="name" autoComplete="name" maxLength={100} required />
      <Field label="Email" name="email" type="email" autoComplete="username" maxLength={200} required />
      <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" maxLength={30} />
      <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required hint="At least 10 characters" />
      <Field label="Repeat the password" name="confirm" type="password" autoComplete="new-password" minLength={10} maxLength={128} required />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" size="lg" disabled={!hydrated || pending}>{pending ? "Sending…" : "Send request"}</Button>
    </form>
  );
}
