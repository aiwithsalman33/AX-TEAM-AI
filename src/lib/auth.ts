import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { eq, sql } from "drizzle-orm";
import { authDatabase } from "@/db/auth-client";
import { account, authEvents, profiles, rateLimit, session, user, verification } from "@/db/schema";
import { env } from "./env";

export const MIN_PASSWORD_LENGTH = 10;

const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

const failureKey = (email: unknown) => `sign-in-failures:${String(email).trim().toLowerCase()}`;

/** Limits guesses against one account, wherever they come from. */
async function assertNotLocked(email: unknown) {
  const [row] = await authDatabase().select().from(rateLimit).where(eq(rateLimit.key, failureKey(email)));
  if (row && row.count >= MAX_FAILURES && Date.now() - row.lastRequest < FAILURE_WINDOW_MS) {
    throw new APIError("TOO_MANY_REQUESTS", { message: "Too many failed attempts. Try again in 15 minutes." });
  }
}

async function recordFailure(email: unknown) {
  const now = Date.now();
  await authDatabase()
    .insert(rateLimit)
    .values({ key: failureKey(email), count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${rateLimit.lastRequest} < ${now - FAILURE_WINDOW_MS} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: now,
      },
    });
}

function createAuth() {
  const { BETTER_AUTH_SECRET, BETTER_AUTH_URL } = env();
  return betterAuth({
    secret: BETTER_AUTH_SECRET,
    baseURL: BETTER_AUTH_URL,
    trustedOrigins: [new URL(BETTER_AUTH_URL).origin],
    database: drizzleAdapter(authDatabase(), {
      provider: "pg",
      schema: { user, session, account, verification, rateLimit },
    }),
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: MIN_PASSWORD_LENGTH, maxPasswordLength: 128 },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: { enabled: false } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: { "/sign-in/email": { window: 60, max: 20 } },
    },
    // Accounts are managed by an admin. Only signing in and out is public.
    disabledPaths: [
      "/sign-up/email", "/update-user", "/change-email", "/change-password", "/set-password", "/delete-user",
      "/request-password-reset", "/reset-password", "/send-verification-email", "/verify-email", "/sign-in/social",
      "/link-social", "/unlink-account",
    ],
    advanced: {
      database: { generateId: "uuid" },
      useSecureCookies: BETTER_AUTH_URL.startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      // The default, stated because Better Auth otherwise skips both checks in tests.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      // Caddy replaces any value sent by the client.
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (data) => {
            const [profile] = await authDatabase()
              .select({ deactivatedAt: profiles.deactivatedAt })
              .from(profiles)
              .where(eq(profiles.userId, data.userId));
            if (!profile || profile.deactivatedAt) {
              throw new APIError("FORBIDDEN", { message: "This account is deactivated. Contact your admin." });
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email") await assertNotLocked(ctx.body?.email);
        if (ctx.path === "/sign-out") {
          const current = await getSessionFromCtx(ctx);
          if (current) {
            await authDatabase().insert(authEvents).values({
              userId: current.user.id,
              type: "logout",
              ipAddress: current.session.ipAddress,
              userAgent: current.session.userAgent,
            });
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/email") return;
        const created = ctx.context.newSession;
        if (!created) {
          await recordFailure(ctx.body?.email);
          return;
        }
        await authDatabase().delete(rateLimit).where(eq(rateLimit.key, failureKey(ctx.body?.email)));
        await authDatabase().insert(authEvents).values({
          userId: created.user.id,
          type: "login",
          ipAddress: created.session.ipAddress,
          userAgent: created.session.userAgent,
        });
      }),
    },
    plugins: [nextCookies()],
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

/** Created on first use, so `next build` needs no secrets. */
export function auth() {
  instance ??= createAuth();
  return instance;
}
