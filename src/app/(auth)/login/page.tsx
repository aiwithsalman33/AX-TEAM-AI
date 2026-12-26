import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CheckedOutNote } from "@/components/checked-out-note";
import { Section, TextLink } from "@/components/page";
import { mailEnabled } from "@/lib/mail";
import { currentUser } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <Section title="Sign in">
      <CheckedOutNote />
      <LoginForm />
      <p className="mt-4 text-sm text-muted-foreground">New here? <TextLink href="/sign-up">Create an account</TextLink></p>
      <p className="mt-2 text-sm text-muted-foreground">{mailEnabled() ? <TextLink href="/forgot-password">Forgot your password?</TextLink> : "Forgot your password? Ask your admin to reset it."}</p>
    </Section>
  );
}
