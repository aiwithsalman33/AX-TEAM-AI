import type { Metadata } from "next";
import { PersonPage } from "@/features/people/person-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Person" };

export default async function UserDetails({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  return <PersonPage viewer={await requireUser("admin")} id={(await params).id} params={await searchParams} />;
}
