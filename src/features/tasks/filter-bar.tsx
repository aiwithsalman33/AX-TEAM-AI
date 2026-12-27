"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { Avatar } from "@/components/page";
import type { Option } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

type Choice = { name: string; label: string; options: Option[]; value?: string };

/** Search and filters. A choice applies at once; the search applies with Enter. */
export function FilterBar({ action, hidden, search, people, choices, clearHref }: {
  action: string; hidden: Record<string, string>; search?: string; people: { name: string; href: string; active: boolean }[]; choices: Choice[]; clearHref?: string;
}) {
  return (
    <Form action={action} prefetch={false} className="flex flex-wrap items-center gap-2" onChange={(e) => { if (e.target instanceof HTMLSelectElement) e.currentTarget.requestSubmit(); }}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <span className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input key={search} type="search" name="q" aria-label="Search tasks" placeholder="Title or AX-12" defaultValue={search} maxLength={100} className="h-8 w-44 pl-8" />
      </span>
      {people.length > 0 && (
        <span className="flex px-1">
          {people.map((p) => (
            <Link key={p.href} href={p.href} prefetch={false} title={p.name} aria-current={p.active || undefined} className={`-ml-1.5 rounded-full ring-2 transition-transform first:ml-0 hover:z-10 hover:-translate-y-0.5 ${p.active ? "z-10 ring-primary" : "ring-background"}`}>
              <Avatar name={p.name} className="size-8 text-xs" /><span className="sr-only">{p.active ? "Show everyone's tasks" : `Tasks of ${p.name}`}</span>
            </Link>
          ))}
        </span>
      )}
      {choices.map((c) => (
        <NativeSelect key={`${c.name}${c.value ?? ""}`} name={c.name} aria-label={`Filter by ${c.label.toLowerCase()}`} defaultValue={c.value ?? ""} size="sm" className="max-w-44">
          <NativeSelectOption value="">{c.label}: all</NativeSelectOption>
          {c.options.map((o) => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
        </NativeSelect>
      ))}
      <button type="submit" className="sr-only">Apply filters</button>
      {clearHref && <Button asChild variant="ghost" size="sm"><Link href={clearHref} prefetch={false}>Clear filters</Link></Button>}
    </Form>
  );
}
