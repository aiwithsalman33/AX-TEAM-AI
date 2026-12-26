import { env } from "@/lib/env";
import { mailEnabled, sendMail } from "@/lib/mail";
import type { Role } from "@/lib/session";
import { formatDate } from "@/lib/time";

export type Welcome = {
  name: string; email: string; role: Role; teams: string[]; joiningDate: string;
  /** Left out when the person chose their own password. */
  temporaryPassword?: string;
};

const FIRST_STEPS: Record<Role, string[]> = {
  employee: ["Check in when you start work, and check out when you finish.", "Open My tasks and press Start on a task to record your time.", "Apply for leave under Leave."],
  manager: ["See who is working on your dashboard.", "Plan projects and assign work under Projects and Tasks.", "Decide on leave and attendance corrections of your team."],
  admin: ["Set up departments and teams.", "Check shifts, holidays and leave types under Company settings.", "Add people and approve new accounts under Users."],
};

export function welcomeText(w: Welcome, site: string): string {
  const steps = [w.temporaryPassword ? "Sign in and choose your own password." : "Sign in with the password you chose when you signed up.", "Check your name and phone number under Settings.", ...FIRST_STEPS[w.role]];
  return [
    `Hello ${w.name},`,
    "Welcome to the Axxeler team! Your account is ready.",
    ["YOUR SIGN-IN DETAILS", `Website: ${site}/login`, `Email: ${w.email}`, ...(w.temporaryPassword ? [`Temporary password: ${w.temporaryPassword}`] : [])].join("\n"),
    ["YOUR ROLE", `Role: ${w.role[0]!.toUpperCase()}${w.role.slice(1)}`, ...(w.teams.length ? [`${w.teams.length > 1 ? "Teams" : "Team"}: ${w.teams.join(", ")}`] : []), `Joining date: ${formatDate(w.joiningDate)}`].join("\n"),
    ["FIRST STEPS", ...steps.map((step, i) => `${i + 1}. ${step}`)].join("\n"),
    "Never share your password. If you have a question, ask your manager or admin.",
    "The Axxeler team",
  ].join("\n\n");
}

/** Sends the welcome email and says what happened, for the admin. */
export async function welcome(w: Welcome): Promise<string> {
  if (!mailEnabled()) return "Email is not set up, so tell them yourself.";
  try {
    await sendMail(w.email, "Welcome to the Axxeler team", welcomeText(w, new URL(env().BETTER_AUTH_URL).origin));
    return `A welcome email was sent to ${w.email}.`;
  } catch (error) {
    console.error("The welcome email could not be sent", error);
    return "The welcome email could not be sent, so tell them yourself.";
  }
}
