import type { ReactNode } from "react";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/session";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  return <Shell user={await requireUser("admin")}>{children}</Shell>;
}
