import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Section } from "@/components/page";
import { SignOutButton } from "@/components/sign-out-button";
import { PasswordForm } from "@/features/people/password-form";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!user.mustChangePassword) redirect("/settings");
  return (
    <Section title="Choose your own password" action={<SignOutButton checkedInAt={null} />}>
      <p className="mb-4 text-sm text-muted-foreground">You signed in with a temporary password. Replace it to continue.</p>
      <PasswordForm goHome />
    </Section>
  );
}
