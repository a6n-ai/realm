import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin as adminPlugin } from "better-auth/plugins/admin";
import { emailOTP } from "better-auth/plugins/email-otp";
import { createLogger } from "@foundry/commons/logger";
import {
  LAST_USER_COOKIE, SIGN_IN_METHOD, authAuditAction, createOrganizationPlugin, encodeLastUser, googleAccountHooks, googleOneTapPlugins,
  googleSocialProviders, lastUserCookieOptions, signInPath,
} from "@foundry/auth";
import { ac, roles } from "./permissions";
import { Role } from "@foundry/commons";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { account, invitation, member, organization, rateLimit, session, users, verification } from "@/db/d1/schema";
import { recordAudit } from "@/lib/services/session-service";
import { isWorkers } from "@foundry/commons/runtime/platform";
import { trustedIpHeaders } from "@/lib/runtime/platform";
import { betterAuthPassword } from "./password";
import { sendAuthOtp, sendStaffInvitation } from "./security-events";

const log = createLogger("auth");
const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

/**
 * Pure sign-in admission rule, split from the DB read so it is testable without
 * an auth instance. `status` is the only "cannot sign in" switch — role decides
 * where a session may go, never whether one may exist.
 */
export function decideSessionAdmission(
  row: { role: string; status: string } | undefined,
): { ok: true } | { ok: false; message: string } {
  if (!row) return { ok: true };
  if (row.status !== "active") {
    return { ok: false, message: "This account is not active. Contact an administrator." };
  }
  return { ok: true };
}

export async function assertSessionAllowed(userId: string): Promise<void> {
  const [u] = await db
    .select({ status: users.status, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const decision = decideSessionAdmission(u);
  if (!decision.ok) throw new APIError("FORBIDDEN", { message: decision.message });
}

export const auth = betterAuth({
  appName: "Xplorers",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "sqlite",
    // organization/member/invitation must be listed too — the organization plugin's
    // own endpoints (acceptInvitation, createInvitation, ...) resolve models through
    // this adapter, and an explicit `schema` here takes precedence over the db's own
    // full schema (see @better-auth/drizzle-adapter's getSchema: `config.schema ||
    // db._.fullSchema`), so an incomplete map throws "model not found" at call time.
    schema: { user: users, account, session, verification, organization, member, invitation, rateLimit },
  }),
  advanced: {
    database: { generateId: false },
    // One edge-set header per runtime, never x-forwarded-for (client-controlled).
    ipAddress: { ipAddressHeaders: trustedIpHeaders() },
  },
  // Workers isolates share no memory, so counters live in Postgres there. Node keeps
  // memory (one process) so EC2 never depends on the rate_limit table.
  rateLimit: { storage: isWorkers() ? "database" : "memory" },
  // cookieCache (compact, 5 min) skips a DB round-trip on getSession. User
  // additionalFields (role, publicId) are still on the cached user object via
  // parseUserOutput; session additionalFields are not. `getSession` still
  // requires publicId — if that ever goes missing on a cache hit, disable this.
  session: {
    expiresIn: SESSION_MAX_AGE_S,
    freshAge: 60 * 60,
    cookieCache: { enabled: true, strategy: "compact", maxAge: 5 * 60 },
  },
  emailAndPassword: {
    enabled: true,
    password: betterAuthPassword,
    // Family signup is a custom action (`signUpCustomer`), not Better Auth
    // `/sign-up/email`. Without this, anyone could POST themselves an account.
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 256,
    requireEmailVerification: false,
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }) => {
      try {
        await db.update(users).set({ passwordSet: true }).where(eq(users.id, user.id));
      } catch (e) {
        log.error({ err: e }, "passwordSet flip after reset failed");
      }
    },
  },
  // Google can be disconnected even when it is the only linked account: email-code
  // sign-in needs no account row, so nobody is locked out by it.
  account: {
    accountLinking: {
      allowUnlinkingAll: true,
      // Signup accounts start unverified, and Better Auth's default would then
      // refuse Google for them. Linking anyway is safe only with the guard in
      // googleAccountHooks (databaseHooks.account below): it drops a password
      // nobody proved they own before Google verifies the address.
      requireLocalEmailVerified: false,
    },
  },
  // Google sign-up only when /signup asks (requestSignUp); /login only signs in.
  // Off until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
  socialProviders: googleSocialProviders({ allowSignUp: true }),
  user: {
    fields: { createdAt: "bauthCreatedAt", updatedAt: "bauthUpdatedAt" },
    additionalFields: {
      role: { type: "string", required: false, defaultValue: Role.USER, input: false },
      publicId: { type: "string", required: false, input: false },
      platformRole: { type: "string", required: false, defaultValue: null, input: false },
    },
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 600,
      allowedAttempts: 5,
      storeOTP: "hashed",
      // Separate switch from emailAndPassword.disableSignUp — without this,
      // `/sign-in/email-otp` creates a user for any mailbox that can receive a
      // code. Account creation stays the explicit, name-collecting signup action.
      disableSignUp: true,
      changeEmail: { enabled: true, verifyCurrentEmail: true },
      sendVerificationOTP: async ({ email, otp, type }) => {
        await sendAuthOtp(email, otp, type);
      },
    }),
    adminPlugin({ ac, roles, defaultRole: Role.USER, adminRoles: [Role.ADMIN] }),
    createOrganizationPlugin({
      db: db as unknown as Parameters<typeof createOrganizationPlugin>[0]["db"],
      organizationTable: organization,
      eq,
      allowUserToCreateOrganization: (user) => user.role !== Role.USER,
      sendInvitationEmail: async (data) => {
        const url = new URL(`/accept-invitation/${data.invitation.id}`, process.env.BETTER_AUTH_URL).toString();
        await sendStaffInvitation({ email: data.email, role: data.invitation.role, inviteUrl: url });
      },
    }),
    // Google One Tap: sign-in only, off without the Google keys.
    ...googleOneTapPlugins(),
    nextCookies(),
  ],
  databaseHooks: {
    account: googleAccountHooks<string>({
      parseId: (raw) => raw,
      isEmailVerified: async (userId) => {
        const [owner] = await db.select({ emailVerified: users.emailVerified }).from(users).where(eq(users.id, userId)).limit(1);
        return Boolean(owner?.emailVerified);
      },
      setImageIfEmpty: async (userId, url) => {
        await db.update(users).set({ image: url }).where(and(eq(users.id, userId), isNull(users.image)));
      },
      onError: (err, message) => log.error({ err }, message),
    }),
    session: {
      create: {
        before: async (sess) => {
          await assertSessionAllowed(sess.userId as string);
        },
      },
      delete: {
        after: async (sess) => {
          try {
            const [user] = await db
              .select({ publicId: users.publicId })
              .from(users)
              .where(eq(users.id, sess.userId as string))
              .limit(1);
            await recordAudit({
              entity: "auth",
              entityPublicId: user?.publicId ?? String(sess.userId),
              operation: "logout",
              changes: null,
              createdBy: null,
            });
          } catch (e) {
            log.error({ err: e }, "audit logout hook failed");
          }
        },
      },
    },
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const failed = ctx.context.returned instanceof APIError;
      const path = signInPath(ctx.path, ctx.params);

      // "Welcome back, Ana" on the next visit to /login, whatever the method.
      const fresh = ctx.context.newSession;
      if (!failed && fresh) {
        const value = encodeLastUser(path, fresh.user);
        if (value) ctx.setCookie(LAST_USER_COOKIE, value, lastUserCookieOptions());
      }

      const auditAction = authAuditAction(ctx.path);
      if (auditAction && !failed) {
        try {
          const body = ctx.body as { email?: string } | undefined;
          const sessionUser = (
            ctx.context as { session?: { user?: { email?: string; publicId?: string } } }
          ).session?.user;
          await recordAudit({
            entity: "auth",
            entityPublicId: sessionUser?.publicId ?? body?.email ?? sessionUser?.email ?? "unknown",
            operation: "update",
            changes: { _action: auditAction },
            createdBy: null,
          });
        } catch (e) {
          log.error({ err: e, action: auditAction }, "auth audit hook failed");
        }
      }

      // Every sign-in method is audited; "email" (password) keeps its old label.
      const method = SIGN_IN_METHOD[path];
      if (!method) return;

      const newSession = ctx.context.newSession;
      if (newSession) {
        try {
          const publicId = (newSession.user as Record<string, unknown>).publicId as string | undefined;
          await recordAudit({
            entity: "auth",
            entityPublicId: publicId ?? newSession.user.id,
            operation: "login",
            changes: { method },
            createdBy: null,
          });
        } catch (e) {
          log.error({ err: e }, "audit login hook failed");
        }
        return;
      }

      if (failed && method !== "google") {
        try {
          const body = ctx.body as { email?: string } | undefined;
          await recordAudit({
            entity: "auth",
            entityPublicId: body?.email ?? "unknown",
            operation: "login_failed",
            changes: { method },
            createdBy: null,
          });
        } catch (e) {
          log.error({ err: e }, "audit login_failed hook failed");
        }
      }
    }),
  },
});

export { signInPath };
