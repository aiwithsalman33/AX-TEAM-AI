"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Field, SelectField, TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import type { Action } from "@/lib/action";

export type CorrectionDefaults = { sessionId?: string; checkInAt?: string; checkOutAt?: string; breaks?: { start: string; end: string }[] };

export function CorrectionForm({ action, submit, defaults = {}, userId, people }: {
  action: Action; submit: string; defaults?: CorrectionDefaults; userId?: string; people?: { value: string; label: string }[];
}) {
  const [breaks, setBreaks] = useState(() => (defaults.breaks ?? []).map((b, i) => ({ ...b, key: i })));
  return (
    <ActionForm action={action} submit={submit}>
      {defaults.sessionId && <input type="hidden" name="sessionId" value={defaults.sessionId} />}
      {userId && <input type="hidden" name="userId" value={userId} />}
      {people && <SelectField label="Employee" name="userId" options={people} placeholder="Choose an employee" required />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Check in" name="checkInAt" type="datetime-local" defaultValue={defaults.checkInAt} required />
        <Field label="Check out" name="checkOutAt" type="datetime-local" defaultValue={defaults.checkOutAt} required />
      </div>
      {breaks.map((b, i) => (
        <fieldset key={b.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm">Break {i + 1}</legend>
          <Field label="Start" name="breakStart[]" type="datetime-local" defaultValue={b.start} required />
          <Field label="End" name="breakEnd[]" type="datetime-local" defaultValue={b.end} required />
          <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setBreaks(breaks.filter((x) => x.key !== b.key))}>Remove break</Button>
        </fieldset>
      ))}
      <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setBreaks([...breaks, { start: "", end: "", key: Date.now() }])}>Add break</Button>
      <TextField label="Reason" name="reason" required maxLength={500} />
    </ActionForm>
  );
}
