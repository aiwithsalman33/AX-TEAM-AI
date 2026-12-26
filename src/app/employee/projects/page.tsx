import type { Metadata } from "next";
import { ProjectsPage } from "@/features/projects/projects-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Projects" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <ProjectsPage user={await requireUser("employee")} archived={(await searchParams).show === "archived"} />;
}
