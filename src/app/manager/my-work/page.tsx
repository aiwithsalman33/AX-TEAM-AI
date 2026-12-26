import type { Metadata } from "next";
import { PageTitle } from "@/components/page";
import { MyAttendance } from "@/features/attendance/my-attendance";
import { MyLeave } from "@/features/leave/views";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "My own work" };

export default async function MyWork({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("manager");
  return (
    <>
      <MyAttendance user={user} params={await searchParams} title="My attendance" />
      <PageTitle title="My leave" description="An admin approves your requests." />
      <MyLeave user={user} />
    </>
  );
}
