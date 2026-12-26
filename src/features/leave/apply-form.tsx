"use client";

import { useEffect, useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Field, SelectField, TextField } from "@/components/fields";
import { applyForLeaveAction, type LeavePreview, previewLeaveAction } from "./actions";

export function ApplyForm({ types }: { types: { id: string; name: string; hint: string }[] }) {
  const [form, setForm] = useState({ leaveTypeId: types[0]?.id ?? "", startDate: "", endDate: "", dayPart: "full" });
  const [preview, setPreview] = useState<LeavePreview>(null);
  const half = form.dayPart !== "full";
  const endDate = half ? form.startDate : form.endDate;

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const result = form.startDate && endDate ? await previewLeaveAction({ ...form, endDate }).catch(() => null) : null;
      if (current) setPreview(result);
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [form, endDate]);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const short = preview && "days" in preview && preview.available !== null && preview.days > preview.available;
  return (
    <ActionForm action={applyForLeaveAction} submit="Send request">
      <SelectField label="Leave type" name="leaveTypeId" value={form.leaveTypeId} onChange={set("leaveTypeId")} options={types.map((t) => ({ value: t.id, label: t.name }))} hint={types.find((t) => t.id === form.leaveTypeId)?.hint} required />
      <SelectField label="Full or half day" name="dayPart" value={form.dayPart} onChange={set("dayPart")} options={[{ value: "full", label: "Full day" }, { value: "first_half", label: "First half" }, { value: "second_half", label: "Second half" }]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={half ? "Date" : "First day"} name="startDate" type="date" value={form.startDate} onChange={set("startDate")} required />
        {half ? <input type="hidden" name="endDate" value={form.startDate} /> : <Field label="Last day" name="endDate" type="date" value={form.endDate} min={form.startDate} onChange={set("endDate")} required />}
      </div>
      <div aria-live="polite" className="text-sm">
        {preview && "error" in preview && <p className="text-destructive">{preview.error}</p>}
        {preview && "days" in preview && (
          <p className="rounded-lg bg-muted p-3">
            This request uses <strong>{preview.days}</strong> day(s). Weekly offs and holidays are not counted.
            {preview.available !== null && <> Available: <strong>{preview.available}</strong> day(s).</>}
            {short && <span className="block text-destructive">Your balance is not enough. Shorten this request and apply for Loss of pay for the remaining days.</span>}
            {preview.needsCertificate && <span className="block">A medical certificate link is needed.</span>}
          </p>
        )}
      </div>
      <TextField label="Reason" name="reason" required maxLength={500} />
      <Field label="Medical certificate link" name="certificateUrl" type="url" placeholder="https://drive.google.com/…" hint="Only when needed. Seen by you, your manager and the admin." maxLength={2000} />
    </ActionForm>
  );
}
