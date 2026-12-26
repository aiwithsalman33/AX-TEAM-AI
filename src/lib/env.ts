import { z } from "zod";

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const schema = z.object({
  DATABASE_URL: postgresUrl,
  AUTH_DATABASE_URL: postgresUrl,
  BETTER_AUTH_SECRET: z.string().min(32),
  /** The public address of the app, for example https://team.example.com */
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
  // Email is optional. Docker Compose passes unset variables as empty text.
  SMTP_HOST: z.string().trim().default(""),
  SMTP_PORT: z.preprocess((v) => v || undefined, z.coerce.number().int().min(1).max(65535).default(587)),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  SMTP_FROM: z.string().trim().default(""),
});

let cached: z.infer<typeof schema> | undefined;

/** Read on first use, not on import, so `next build` needs no secrets. */
export function env() {
  cached ??= schema.parse(process.env);
  return cached;
}
