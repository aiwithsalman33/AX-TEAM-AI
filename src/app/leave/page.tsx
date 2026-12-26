import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";

/** The address in leave emails. It opens the leave page of whoever is signed in. */
export default async function Leave() {
  redirect(`/${(await requireUser()).role}/leave`);
}
