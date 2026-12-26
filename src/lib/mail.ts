import { createTransport, type Transporter } from "nodemailer";
import { env } from "./env";

let transport: Transporter | undefined;

/** Email is optional. Without it, an admin resets forgotten passwords. */
export const mailEnabled = () => env().SMTP_HOST !== "" && env().SMTP_FROM !== "";

/** Port 465 uses TLS from the start. Port 587 must switch to TLS before the password is sent. */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = env();
  if (!mailEnabled()) throw new Error("SMTP is not configured");
  transport ??= createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    requireTLS: SMTP_PORT === 587,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  await transport.sendMail({ from: SMTP_FROM, to, subject, text });
}
