import type { Metadata } from "next";
import { ProjectPage } from "@/features/projects/project-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Project" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectPage user={await requireUser("employee")} id={(await params).id} />;
}
