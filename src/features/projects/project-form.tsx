"use client";

import { ActionForm } from "@/components/action-form";
import { Field, SelectField, TextField } from "@/components/fields";
import { createProjectAction, updateProjectAction } from "./actions";

type Project = { id: string; name: string; description: string | null; startDate: string; dueDate: string };

/** The team is fixed once the project exists. */
export function ProjectForm({ project, teams = [], startDate, dueDate }: { project?: Project; teams?: { value: string; label: string }[]; startDate: string; dueDate: string }) {
  return (
    <ActionForm action={project ? updateProjectAction : createProjectAction} submit={project ? "Save" : "Create project"}>
      {project && <input type="hidden" name="id" value={project.id} />}
      <Field label="Name" name="name" defaultValue={project?.name} required maxLength={200} />
      {!project && <SelectField label="Team" name="teamId" options={teams} required />}
      <TextField label="Description" name="description" defaultValue={project?.description ?? ""} maxLength={5000} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" name="startDate" type="date" defaultValue={startDate} required />
        <Field label="Due date" name="dueDate" type="date" defaultValue={dueDate} required />
      </div>
    </ActionForm>
  );
}
