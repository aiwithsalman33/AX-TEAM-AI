"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { type ActionState, formToObject } from "@/lib/action";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { optionalText, text } from "@/lib/validation";
import { requestSignup } from "./signup";

const schema = z
  .object({
    name: text("Name", 100),
    email: z.email("Enter a valid email address.").trim().toLowerCase().max(200, "This email address is too long."),
    phone: optionalText(30),
    password: z.string({ error: "Choose a password." }).min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`).max(128, "This password is too long."),
    confirm: z.string({ error: "Repeat the password." }),
  })
  .refine((v) => v.password === v.confirm, "The passwords do not match.");

/** Public: the only action that works without signing in. */
export async function requestSignupAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { name, email, phone, password } = schema.parse(formToObject(form));
    // Caddy replaces any value sent by the client.
    await requestSignup({ name, email, phone, password }, (await headers()).get("x-forwarded-for") ?? "unknown");
    return { ok: true, message: "Your request was sent." };
  } catch (error) {
    const message = userMessage(error);
    if (!message) console.error("A sign-up request failed", error);
    return { ok: false, message: message ?? "Something went wrong. Please try again." };
  }
}
