import { z } from "zod";

export const id = z.uuid("Choose an item from the list.");
export const optionalId = id.optional();
export const date = z.iso.date("Enter a valid date.");
export const time = z.iso.time("Enter a valid time.");
export const localDateTime = z.iso.datetime({ local: true, error: "Enter a valid date and time." });
export const text = (label: string, max = 200) =>
  z.string({ error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max, `${label} is too long.`);
export const optionalText = (max = 200) => z.string().trim().max(max, "This text is too long.").optional();
export const checkbox = z.literal("on").optional().transform((v) => v === "on");

/** Only https links on drive.google.com. The database enforces the same rule. */
export const driveLink = z
  .string({ error: "Add a Google Drive link." })
  .trim()
  .max(2000, "This link is too long.")
  .refine((value) => {
    if (!/^https:\/\/drive\.google\.com\/\S+$/.test(value) || !URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && url.host === "drive.google.com";
  }, "Only https links on drive.google.com are accepted.");
