import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

let cached: z.infer<typeof schema> | undefined;

/** Read on first use, not on import, so `next build` needs no secrets. */
export function env() {
  cached ??= schema.parse(process.env);
  return cached;
}
