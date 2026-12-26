import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Section } from "@/components/page";
import { currentUser } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <Section title="Sign in">
      <LoginForm />
      <p className="mt-4 text-sm text-muted-foreground">Forgot your password? Ask your admin to reset it.</p>
    </Section>
  );
}
