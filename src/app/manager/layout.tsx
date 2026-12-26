import type { ReactNode } from "react";
import { Shell } from "@/components/shell";

export default function ManagerLayout({ children }: { children: ReactNode }) {
  return <Shell role="manager">{children}</Shell>;
}
