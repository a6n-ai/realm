import { encodeLastUser, LAST_USER_COOKIE, lastUserCookieOptions } from "@foundry/auth/last-user";
import { workerAuthOptions, type WorkerAuthStore } from "@foundry/auth/tanstack";
import { newId } from "@foundry/database";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { waitUntil } from "cloudflare:workers";
import { desc, eq } from "drizzle-orm";
import { getDb, type CrmDb } from "../../db/client";
import {
  accounts,
  invitations,
  members,
  organizationRoles,
  organizations,
  rateLimits,
  sessions,
  teamMembers,
  teams,
  users,
  verifications,
} from "../../db/schema";
import type { Env } from "../../env";
import { codeEvent, renderAccountMail } from "../mail/account";
import { sendAccountEvent } from "./account-mails";
import { mailerFor } from "../mail/mailer";
import { trustedIpHeaders } from "../runtime/platform";
import { readSecret } from "../secrets";
import { orgAc, orgRoles } from "./permissions";

const ID_PREFIX: Record<string, string> = {
  user: "usr",
  session: "ses",
  account: "acc",
  verification: "ver",
  rateLimit: "rlm",
  organization: "org",
  member: "mem",
  invitation: "ivt",
  team: "tea",
  teamMember: "tmm",
  organizationRole: "orl",
};

export function prefixFor(model: string): string {
  const prefix = ID_PREFIX[model];
  if (!prefix) throw new Error(`no id prefix for Better Auth model "${model}"`);
  return prefix;
}

// The adapter looks up singular keys while the tables are plural.
export const authSchemaMap = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
  rateLimit: rateLimits,
  organization: organizations,
  member: members,
  invitation: invitations,
  team: teams,
  teamMember: teamMembers,
  organizationRole: organizationRoles,
};

function authStore(db: CrmDb, env: Env): WorkerAuthStore {
  const isStaff = async (userId: string) => (await db.select({ id: members.id }).from(members).where(eq(members.userId, userId)).limit(1)).length > 0;
  return {
    statusByEmail: async (email) => (await db.select({ status: users.status }).from(users).where(eq(users.email, email)))[0]?.status ?? null,
    statusById: async (id) => (await db.select({ status: users.status }).from(users).where(eq(users.id, id)))[0]?.status ?? null,
    newestOrganizationId: async (userId) =>
      (
        await db
          .select({ organizationId: members.organizationId })
          .from(members)
          .where(eq(members.userId, userId))
          .orderBy(desc(members.createdAt))
          .limit(1)
      )[0]?.organizationId ?? null,
    markPasswordSet: async (userId) => {
      const [was] = await db.select({ id: users.id, email: users.email, name: users.name, passwordSet: users.passwordSet }).from(users).where(eq(users.id, userId));
      await db.update(users).set({ passwordSet: true }).where(eq(users.id, userId));
      // The first password of an invited account is not a change.
      if (was?.passwordSet) waitUntil(sendAccountEvent(env, db, "password_changed", was));
    },
    touchSignIn: async (userId) => {
      const [was] = await db.select({ id: users.id, email: users.email, name: users.name, lastSignInAt: users.lastSignInAt }).from(users).where(eq(users.id, userId));
      await db.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, userId));
      if (was && was.lastSignInAt === null && !(await isStaff(userId))) waitUntil(sendAccountEvent(env, db, "welcome", was));
    },
  };
}

// The one options source: createAuth builds from it and the schema test reads its plugins.
export function authOptions(env: Env, secret: string | undefined) {
  const db = getDb(env);
  const options = workerAuthOptions({
    appName: "Gharka",
    secret,
    baseURL: env.BETTER_AUTH_URL,
    database: drizzleAdapter(db, { provider: "sqlite", schema: authSchemaMap }),
    store: authStore(db, env),
    generateId: (model) => newId(prefixFor(model)),
    ipAddressHeaders: trustedIpHeaders(),
    waitUntil: (promise) => waitUntil(promise),
    // Resolved at send time so a missing Relay binding never breaks password sign-in.
    sendCode: async (email, otp, type) => {
      const rendered = await renderAccountMail(db, codeEvent(type), { email, vars: { code: otp }, action: { code: otp } });
      await mailerFor(env).sendSignInCode(email, otp, type, rendered);
    },
    organization: {
      ac: orgAc,
      roles: orgRoles,
      teams: { enabled: true, defaultTeam: { enabled: false } },
      dynamicAccessControl: { enabled: true },
    },
    // Last, as better-auth requires: it writes Set-Cookie through TanStack's response.
    plugins: [tanstackStartCookies()],
  });
  // Customers sign in on the public site and see their plan on the app host: one cookie for both. A bare
  // hostname (local dev) has no parent domain to share.
  const site = new URL(env.PUBLIC_URL).hostname;
  return {
    ...options,
    hooks: {
      ...options.hooks,
      // "Welcome back" on the next visit to /login; see @foundry/auth last-user.
      after: createAuthMiddleware(async (ctx) => {
        const fresh = ctx.context.newSession;
        if (!fresh || ctx.context.returned instanceof APIError) return;
        const value = encodeLastUser(ctx.path, fresh.user);
        if (value) ctx.setCookie(LAST_USER_COOKIE, value, lastUserCookieOptions(env.BETTER_AUTH_URL.startsWith("https://")));
      }),
    },
    trustedOrigins: [...(options.trustedOrigins ?? []), new URL(env.PUBLIC_URL).origin],
    advanced: { ...options.advanced, ...(site.includes(".") ? { crossSubDomainCookies: { enabled: true, domain: site } } : {}) },
  };
}

export async function createAuth(env: Env) {
  return betterAuth(authOptions(env, await readSecret(env.BETTER_AUTH_SECRET)));
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;
