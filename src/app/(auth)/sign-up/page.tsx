import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Section, TextLink } from "@/components/page";
import { currentUser } from "@/lib/session";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignupPage() {
  if (await currentUser()) redirect("/");
  return (
    <Section title="Create an account">
      <SignupForm />
      <p className="mt-4 text-sm text-muted-foreground">Already have an account? <TextLink href="/login">Sign in</TextLink></p>
    </Section>
  );
}
