import type { Metadata } from "next";
import { ReportsPage } from "@/features/reports/reports-page";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Reports" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <ReportsPage user={await requireUser("employee")} params={await searchParams} />;
}
