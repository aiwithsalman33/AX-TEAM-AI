import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Section, TextLink } from "@/components/page";
import { mailEnabled } from "@/lib/mail";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  if (!mailEnabled()) redirect("/login");
  return (
    <Section title="Forgot your password?">
      <ForgotForm />
      <p className="mt-4 text-sm"><TextLink href="/login">Back to sign in</TextLink></p>
    </Section>
  );
}
