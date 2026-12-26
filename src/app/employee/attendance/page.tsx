import type { Metadata } from "next";
import { MyAttendance } from "@/features/attendance/my-attendance";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Attendance" };

export default async function EmployeeAttendance({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <MyAttendance user={await requireUser("employee")} params={await searchParams} title="Attendance" />;
}
