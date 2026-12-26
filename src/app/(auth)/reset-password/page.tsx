import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Section, TextLink } from "@/components/page";
import { mailEnabled } from "@/lib/mail";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  if (!mailEnabled() || typeof token !== "string") redirect("/login");
  return (
    <Section title="Choose a new password">
      <ResetForm token={token} />
      <p className="mt-4 text-sm"><TextLink href="/forgot-password">Send a new link</TextLink></p>
    </Section>
  );
}
