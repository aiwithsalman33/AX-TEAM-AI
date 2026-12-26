import type { ReactNode } from "react";
import { Shell } from "@/components/shell";

export default function EmployeeLayout({ children }: { children: ReactNode }) {
  return <Shell role="employee">{children}</Shell>;
}
