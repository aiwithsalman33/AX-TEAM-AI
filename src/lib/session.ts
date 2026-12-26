import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { withUser } from "@/db/client";
import { companySettings, profiles } from "@/db/schema";
import { auth } from "./auth";

export type Role = "admin" | "manager" | "employee";

/** The signed-in user with their role read from the database, or null. */
export const currentUser = cache(async () => {
  const session = await auth().api.getSession({ headers: await headers() });
  if (!session) return null;
  return withUser(session.user.id, async (tx) => {
    const [row] = await tx
      .select({
        id: profiles.userId,
        name: profiles.name,
        email: profiles.email,
        phone: profiles.phone,
        role: profiles.role,
        teamId: profiles.teamId,
        mustChangePassword: profiles.mustChangePassword,
        tourDoneAt: profiles.tourDoneAt,
        timezone: companySettings.timezone,
      })
      .from(profiles)
      .innerJoin(companySettings, eq(companySettings.id, 1))
      .where(eq(profiles.userId, session.user.id));
    return row ?? null;
  });
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

/** For pages. Sends the visitor elsewhere unless they have one of the roles. */
export async function requireUser(...roles: Role[]): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (roles.length > 0 && !roles.includes(user.role)) redirect("/");
  return user;
}
