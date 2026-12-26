"use client";

import { type FormEvent, useState } from "react";
import { Field } from "@/components/fields";
import { TextLink } from "@/components/page";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/components/use-hydrated";
import { post } from "../post";

export function ResetForm({ token }: { token: string }) {
  const hydrated = useHydrated();
  const [state, setState] = useState<{ pending?: boolean; error?: string | null; done?: boolean }>({});
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("next") !== form.get("confirm")) return setState({ error: "The passwords do not match." });
    setState({ pending: true });
    const error = await post("/reset-password", { token, newPassword: form.get("next") }, "This link has expired or was already used. Ask for a new one.");
    setState({ error, done: !error });
  }
  if (state.done) return <p role="status" className="text-sm">Your password is changed, and you are signed out everywhere. <TextLink href="/login">Sign in</TextLink></p>;
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-4">
      <Field label="New password" name="next" type="password" autoComplete="new-password" minLength={10} maxLength={128} required hint="At least 10 characters" />
      <Field label="Repeat the new password" name="confirm" type="password" autoComplete="new-password" minLength={10} maxLength={128} required />
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" size="lg" disabled={!hydrated || state.pending}>Save password</Button>
    </form>
  );
}
