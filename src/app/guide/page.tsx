import type { Metadata } from "next";
import { PageTitle, Tabs, TextLink } from "@/components/page";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { GUIDE } from "@/features/guide/guide-content";
import { requireUser, type Role } from "@/lib/session";

export const metadata: Metadata = { title: "Guide" };

/** Managers and admins may also read the guides of the people they help. */
const READABLE: Record<Role, Role[]> = { admin: ["admin", "manager", "employee"], manager: ["manager", "employee"], employee: ["employee"] };
const NAMES: Record<Role, string> = { admin: "For admins", manager: "For managers", employee: "For employees" };

export default async function GuidePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const wanted = (await searchParams).for;
  const role = READABLE[user.role].find((r) => r === wanted) ?? user.role;
  const topics = GUIDE[role];
  return (
    <Shell>
      <PageTitle title="Guide" description="How to use each page, step by step.">
        <Button asChild variant="outline"><a href={`/${user.role}?tour=1`}>Take the tour</a></Button>
      </PageTitle>
      {READABLE[user.role].length > 1 && <Tabs label="Guide" items={READABLE[user.role].map((r) => ({ href: `?for=${r}`, label: NAMES[r], active: r === role }))} />}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="grid gap-12">
          {topics.map((t) => (
            <section key={t.id} id={t.id} aria-labelledby={`${t.id}-title`} className="grid scroll-mt-20 gap-4">
              <div><h2 id={`${t.id}-title`} className="text-lg font-semibold">{t.title}</h2><p className="mt-1 max-w-2xl text-muted-foreground">{t.text}</p></div>
              <ol className="grid max-w-2xl list-decimal gap-2 pl-5 marker:text-muted-foreground">{t.steps.map((s) => <li key={s} className="pl-1">{s}</li>)}</ol>
              {t.image && (
                // Already small files, so the image optimiser would only cost memory.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/guide/${t.image.name}.webp`} alt={t.image.alt} width={1280} height={800} loading="lazy" className="h-auto w-full rounded-xl border" />
              )}
              {t.link && role === user.role && <p><TextLink href={t.link.href}>{t.link.label}</TextLink></p>}
            </section>
          ))}
        </div>
        <nav aria-label="On this page" className="sticky top-24 grid gap-2 border-l pl-4 text-sm max-lg:hidden">
          <p className="font-medium">On this page</p>
          {topics.map((t) => <a key={t.id} href={`#${t.id}`} className="text-muted-foreground hover:text-foreground">{t.title}</a>)}
        </nav>
      </div>
    </Shell>
  );
}
