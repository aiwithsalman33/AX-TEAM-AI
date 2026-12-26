"use client";

import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/fields";
import type { Action } from "@/lib/action";
import { changePasswordAction } from "./password-action";

export function PasswordForm({ goHome = false }: { goHome?: boolean }) {
  const action: Action = async (previous, form) => {
    const result = await changePasswordAction(previous, form);
    // A full load, so no page cached for another user survives.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (result?.ok && goHome) window.location.assign("/");
    return result;
  };
  return (
    <ActionForm action={action} submit="Change password">
      <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
      <Field label="New password" name="next" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters" />
      <Field label="Repeat the new password" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
    </ActionForm>
  );
}
