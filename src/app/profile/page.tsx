import { redirect } from "next/navigation";

/** The profile moved to the settings. Older emails still link here. */
export default function ProfilePage() {
  redirect("/settings");
}
