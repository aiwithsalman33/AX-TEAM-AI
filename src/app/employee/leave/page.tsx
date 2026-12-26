import type { Metadata } from "next";
import { PageTitle } from "@/components/page";
import { MyLeave } from "@/features/leave/views";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Leave" };

export default async function EmployeeLeave() {
  const user = await requireUser("employee");
  return <><PageTitle title="Leave" /><MyLeave user={user} /></>;
}
