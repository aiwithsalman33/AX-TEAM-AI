"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Field, SelectField, TextField } from "@/components/fields";
import type { tasks } from "@/db/schema";
import { createTaskAction, updateTaskAction } from "./actions";
import { PRIORITY_LABEL, TYPE_LABEL } from "./workflow";

export type TeamOption = { id: string; label: string };
export type MemberOption = { id: string; name: string; teamId: string | null };

export type ProjectOption = { id: string; name: string; teamId: string };

/** With `projectId`, the new task is a module of that project. */
export function TaskForm({ task, teams, members, projects, projectId }: { task?: typeof tasks.$inferSelect; teams: TeamOption[]; members: MemberOption[]; projects: ProjectOption[]; projectId?: string }) {
  const [teamId, setTeamId] = useState(task?.teamId ?? projects.find((p) => p.id === projectId)?.teamId ?? teams[0]?.id ?? "");
  const own = projects.filter((p) => p.teamId === teamId);
  // An archived project is not in the list. Without this, saving the task would take it out of its project.
  if (task?.projectId && task.teamId === teamId && !own.some((p) => p.id === task.projectId)) own.push({ id: task.projectId, name: "Archived project", teamId });
  return (
    <ActionForm action={task ? updateTaskAction : createTaskAction} submit={task ? "Save" : projectId ? "Add module" : "Create task"}>
      {task && <input type="hidden" name="id" value={task.id} />}
      <Field label="Title" name="title" defaultValue={task?.title} required maxLength={200} />
      <TextField label="Description" name="description" defaultValue={task?.description ?? ""} maxLength={5000} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Team" name="teamId" value={teamId} onChange={(e) => setTeamId(e.target.value)} options={teams.map((t) => ({ value: t.id, label: t.label }))} required />
        <SelectField key={`project${teamId}`} label="Project" name="projectId" defaultValue={own.some((p) => p.id === (task?.projectId ?? projectId)) ? (task?.projectId ?? projectId) : ""} placeholder="No project" options={own.map((p) => ({ value: p.id, label: p.name }))} />
        <SelectField key={teamId} label="Assignee" name="assigneeId" defaultValue={task?.teamId === teamId ? (task.assigneeId ?? "") : ""} placeholder="Unassigned" options={members.filter((m) => m.teamId === teamId).map((m) => ({ value: m.id, label: m.name }))} />
        <SelectField label="Type" name="type" defaultValue={task?.type ?? "general"} options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} hint="A video edit needs a Drive link before its review." />
        <SelectField label="Priority" name="priority" defaultValue={task?.priority ?? "medium"} options={Object.entries(PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} />
        <Field label="Due date" name="dueDate" type="date" defaultValue={task?.dueDate ?? ""} />
        {!task && <SelectField label="Add to" name="status" options={[{ value: "todo", label: "To do" }, { value: "backlog", label: "Backlog, to plan later" }]} />}
      </div>
      {!task && <TextField label="Stages (optional)" name="stages" maxLength={5000} hint="Write one stage per line, for example: Script, Rough cut, Final edit." />}
    </ActionForm>
  );
}
