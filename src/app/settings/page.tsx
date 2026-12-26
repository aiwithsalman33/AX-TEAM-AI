import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/fields";
import { Avatar, PageTitle, TextLink } from "@/components/page";
import { Shell } from "@/components/shell";
import { ThemeChoice } from "@/components/theme";
import { withUser } from "@/db/client";
import { updateProfileAction } from "@/features/people/actions";
import { PasswordForm } from "@/features/people/password-form";
import { myTeam } from "@/features/people/service";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

const Row = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <section aria-label={title} className="grid gap-5 p-6 md:grid-cols-[16rem_minmax(0,28rem)] md:gap-12">
    <div><h2 className="font-semibold">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>
    <div>{children}</div>
  </section>
);

export default async function SettingsPage() {
  const user = await requireUser();
  const team = await withUser(user.id, myTeam);
  return (
    <Shell>
      <PageTitle title="Settings" description="Your profile, password and theme." />
      <div className="divide-y rounded-xl border bg-card">
        <Row title="Profile" description="Your name and phone number, as your team sees them.">
          <div className="mb-5 flex items-center gap-4">
            <Avatar name={user.name} className="size-14 text-lg" />
            <p className="text-sm"><span className="block font-medium capitalize">{user.role}</span><span className="text-muted-foreground">{team ? `${team.department}, ${team.team}. Managed by ${team.managers.join(", ") || "the admin"}.` : user.email}</span></p>
          </div>
          <ActionForm action={updateProfileAction} submit="Save profile" keepValues>
            <Field label="Name" name="name" defaultValue={user.name} required maxLength={100} />
            <Field label="Phone" name="phone" type="tel" defaultValue={user.phone ?? ""} maxLength={30} />
            <Field label="Email" value={user.email} readOnly disabled hint={user.role === "admin" ? "Change it under Users." : "Ask an admin to change your email."} />
          </ActionForm>
        </Row>
        <Row title="Password" description="Use a password that you do not use anywhere else."><PasswordForm /></Row>
        <Row title="Appearance" description="Device follows the theme of your phone or computer. The choice is saved in this browser."><ThemeChoice /></Row>
        {user.role === "admin" && <Row title="Company" description="Shifts, holidays, leave types, timezone and email."><TextLink href="/admin/settings">Open company settings</TextLink></Row>}
      </div>
    </Shell>
  );
}
