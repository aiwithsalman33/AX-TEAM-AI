import type { ReactNode } from "react";
import { Shell } from "@/components/shell";
import { withUser } from "@/db/client";
import { openSession } from "@/features/attendance/service";
import { requireUser } from "@/lib/session";

export default async function EmployeeLayout({ children }: { children: ReactNode }) {
  const user = await requireUser("employee");
  const session = await withUser(user.id, (tx) => openSession(tx, user.id));
  return <Shell user={user} checkedIn={session !== null}>{children}</Shell>;
}
