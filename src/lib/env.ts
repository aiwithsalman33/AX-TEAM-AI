import { z } from "zod";

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const schema = z.object({
  DATABASE_URL: postgresUrl,
  AUTH_DATABASE_URL: postgresUrl,
  BETTER_AUTH_SECRET: z.string().min(32),
  /** The public address of the app, for example https://team.example.com */
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
});

let cached: z.infer<typeof schema> | undefined;

/** Read on first use, not on import, so `next build` needs no secrets. */
export function env() {
  cached ??= schema.parse(process.env);
  return cached;
}
