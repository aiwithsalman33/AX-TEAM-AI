"use client";

import { type FormEvent, useState } from "react";
import { Field } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/components/use-hydrated";
import { post } from "../post";

export function ForgotForm() {
  const hydrated = useHydrated();
  const [state, setState] = useState<{ pending?: boolean; error?: string | null; sent?: boolean }>({});
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setState({ pending: true });
    const error = await post("/request-password-reset", { email }, "Enter a valid email address.");
    setState({ error, sent: !error });
  }
  if (state.sent) return <p role="status" className="text-sm">If this address has an account, a link is on its way. It works for 30 minutes. Check the spam folder too.</p>;
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-4">
      <Field label="Email" name="email" type="email" autoComplete="username" required hint="We send you a link to choose a new password." />
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" size="lg" disabled={!hydrated || state.pending}>Send link</Button>
    </form>
  );
}
