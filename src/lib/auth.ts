import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { eq, sql } from "drizzle-orm";
import { authDatabase } from "@/db/auth-client";
import { account, authEvents, profiles, rateLimit, session, user, verification } from "@/db/schema";
import { env } from "./env";
import { mailEnabled, sendMail } from "./mail";

export const MIN_PASSWORD_LENGTH = 10;

const MAX_FAILURES = 10;
const MAX_RESET_EMAILS = 3;
const WINDOW_MS = 15 * 60 * 1000;
const RESET_MINUTES = 30;

const failureKey = (email: unknown) => `sign-in-failures:${String(email).trim().toLowerCase()}`;
const resetKey = (email: unknown) => `reset-emails:${String(email).trim().toLowerCase()}`;

/** Limits attempts against one account, wherever they come from. */
async function assertBelow(key: string, limit: number, message: string) {
  const [row] = await authDatabase().select().from(rateLimit).where(eq(rateLimit.key, key));
  if (row && row.count >= limit && Date.now() - row.lastRequest < WINDOW_MS) {
    throw new APIError("TOO_MANY_REQUESTS", { message });
  }
}

async function countAttempt(key: string) {
  const now = Date.now();
  await authDatabase()
    .insert(rateLimit)
    .values({ key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${rateLimit.lastRequest} < ${now - WINDOW_MS} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: now,
      },
    });
}

const clearAttempts = (key: string) => authDatabase().delete(rateLimit).where(eq(rateLimit.key, key));

/**
 * Not awaited by the caller, so the response takes equally long whether or not
 * the address belongs to an account.
 */
async function sendResetEmail(to: { id: string; name: string; email: string }, token: string) {
  const [profile] = await authDatabase().select({ deactivatedAt: profiles.deactivatedAt }).from(profiles).where(eq(profiles.userId, to.id));
  if (!profile || profile.deactivatedAt) return;
  const link = `${new URL(env().BETTER_AUTH_URL).origin}/reset-password?token=${encodeURIComponent(token)}`;
  await sendMail(to.email, "Reset your password", [
    `Hello ${to.name},`, "Use this link to choose a new password:", link,
    `It works once and expires in ${RESET_MINUTES} minutes. If you did not ask for this, ignore this email. Your password stays the same.`,
  ].join("\n\n"));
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
    emailAndPassword: {
      enabled: true, disableSignUp: true, minPasswordLength: MIN_PASSWORD_LENGTH, maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: RESET_MINUTES * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: to, token }) => {
        void sendResetEmail(to, token).catch((error) => console.error("The password reset email could not be sent", error));
      },
      onPasswordReset: async ({ user: owner }) => {
        await authDatabase().update(profiles).set({ mustChangePassword: false }).where(eq(profiles.userId, owner.id));
        await clearAttempts(failureKey(owner.email));
      },
    },
    verification: { storeIdentifier: "hashed" }, // a leaked database cannot be used to reset passwords
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: { enabled: false } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: { "/sign-in/email": { window: 60, max: 20 }, "/request-password-reset": { window: 60, max: 10 }, "/reset-password": { window: 60, max: 10 } },
    },
    // Accounts are managed by an admin. Only signing in and out is public, and
    // resetting a password when email is configured.
    disabledPaths: [
      "/sign-up/email", "/update-user", "/change-email", "/change-password", "/set-password", "/delete-user",
      ...(mailEnabled() ? [] : ["/request-password-reset", "/reset-password"]), "/send-verification-email", "/verify-email", "/sign-in/social",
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
        if (ctx.path === "/sign-in/email") {
          await assertBelow(failureKey(ctx.body?.email), MAX_FAILURES, "Too many failed attempts. Try again in 15 minutes.");
        }
        if (ctx.path === "/request-password-reset") {
          const key = resetKey(ctx.body?.email); // counted for unknown addresses too, to reveal nothing
          await assertBelow(key, MAX_RESET_EMAILS, "Too many requests for this address. Try again in 15 minutes.");
          await countAttempt(key);
        }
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
          await countAttempt(failureKey(ctx.body?.email));
          return;
        }
        await clearAttempts(failureKey(ctx.body?.email));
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
