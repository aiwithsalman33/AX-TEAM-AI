"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Field, SelectField, TextField } from "@/components/fields";
import type { tasks } from "@/db/schema";
import { createTaskAction, updateTaskAction } from "./actions";

export type TeamOption = { id: string; label: string };
export type MemberOption = { id: string; name: string; teamId: string | null };

export function TaskForm({ task, teams, members }: { task?: typeof tasks.$inferSelect; teams: TeamOption[]; members: MemberOption[] }) {
  const [teamId, setTeamId] = useState(task?.teamId ?? teams[0]?.id ?? "");
  return (
    <ActionForm action={task ? updateTaskAction : createTaskAction} submit={task ? "Save" : "Create task"}>
      {task && <input type="hidden" name="id" value={task.id} />}
      <Field label="Title" name="title" defaultValue={task?.title} required maxLength={200} />
      <TextField label="Description" name="description" defaultValue={task?.description ?? ""} maxLength={5000} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Team" name="teamId" value={teamId} onChange={(e) => setTeamId(e.target.value)} options={teams.map((t) => ({ value: t.id, label: t.label }))} required />
        <SelectField key={teamId} label="Assignee" name="assigneeId" defaultValue={task?.teamId === teamId ? (task.assigneeId ?? "") : ""} placeholder="Nobody yet" options={members.filter((m) => m.teamId === teamId).map((m) => ({ value: m.id, label: m.name }))} />
        <SelectField label="Type" name="type" defaultValue={task?.type ?? "general"} options={[{ value: "general", label: "General" }, { value: "video_edit", label: "Video edit" }]} hint="A video edit needs a Drive link to be completed." />
        <SelectField label="Priority" name="priority" defaultValue={task?.priority ?? "medium"} options={["low", "medium", "high", "urgent"].map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }))} />
        <Field label="Due date" name="dueDate" type="date" defaultValue={task?.dueDate ?? ""} />
      </div>
    </ActionForm>
  );
}
