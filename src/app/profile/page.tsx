import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/fields";
import { PageTitle, Section } from "@/components/page";
import { Shell } from "@/components/shell";
import { withUser } from "@/db/client";
import { openSession } from "@/features/attendance/service";
import { updateProfileAction } from "@/features/people/actions";
import { PasswordForm } from "@/features/people/password-form";
import { myTeam } from "@/features/people/service";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  const { team, session } = await withUser(user.id, async (tx) => ({ team: await myTeam(tx), session: await openSession(tx, user.id) }));
  return (
    <Shell user={user} checkedIn={session !== null}>
      <PageTitle title="Profile" description={team ? `${team.department}, ${team.team}. Managed by ${team.managers.join(", ") || "the admin"}.` : undefined} />
      <div className="grid gap-5 md:grid-cols-2">
        <Section title="Your details">
          <ActionForm action={updateProfileAction} submit="Save" keepValues>
            <Field label="Name" name="name" defaultValue={user.name} required maxLength={100} />
            <Field label="Phone" name="phone" type="tel" defaultValue={user.phone ?? ""} maxLength={30} />
            <Field label="Email" value={user.email} readOnly disabled hint="Ask an admin to change your email." />
          </ActionForm>
        </Section>
        <Section title="Password"><PasswordForm /></Section>
      </div>
    </Shell>
  );
}
