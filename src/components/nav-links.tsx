"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

export function NavLinks({ links }: { links: [string, string][] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3">
      {links.map(([href, label], i) => {
        const active = i === 0 ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("border-b-2 border-transparent px-2 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground", active && "border-primary font-medium text-foreground")}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
