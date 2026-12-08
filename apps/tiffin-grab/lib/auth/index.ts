import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin as adminPlugin, captcha, emailOTP, magicLink } from "better-auth/plugins";
import { CAPTCHA_ENDPOINTS, turnstileKeys } from "./captcha";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { and, eq, isNull } from "drizzle-orm";
import {
  LAST_USER_COOKIE, SIGN_IN_METHOD, authAuditAction, createOrganizationPlugin, encodeLastUser, googleAccountHooks, googleOneTapPlugins,
  googleSocialProviders, lastUserCookieOptions, signInPath,
} from "@foundry/auth";
import { OTP_LENGTH, OTP_TTL_SECONDS, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, Role } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { db } from "@/db/client";
import { account, invitation, member, organization, organizationRole, rateLimit, session, users, verification } from "@/db/schema";
import { betterAuthPassword } from "./password";
import { ac, orgRoles, roles } from "./permissions";
import {
  notifyNewLoginIfNewDevice,
  notifyPasswordChanged,
  sendAuthOtp,
  sendInviteLinkEmail,
  sendVerification,
} from "./security-events";
import { isWorkers } from "@foundry/commons/runtime/platform";
import { trustedIpHeaders } from "@/lib/runtime/platform";
import { recordAudit } from "@/lib/identity/audit";
import { invalidateAssignableStaff } from "@/lib/staff/assignable-staff";

import { AUTH_COOKIE_PREFIX } from "./cookie-prefix";
import { authBaseUrl, authSecret, cookieDomain, e2eBaseUrl, isProduction } from "@/lib/runtime/env";

const log = createLogger("auth");

export const DISABLED_PATHS = [
  "/sign-in/magic-link",
  "/organization/create",
  "/organization/update",
  "/organization/delete",
  "/organization/update-member-role",
  // Reads that check only for a member row, not member:read; the app never calls them over HTTP.
  "/organization/get-full-organization",
  "/organization/list-members",
  "/organization/remove-member",
  "/organization/invite-member",
  "/organization/cancel-invitation",
  "/organization/leave",
  "/organization/create-role",
  "/organization/update-role",
  "/organization/delete-role",
  "/admin/ban-user",
  "/admin/unban-user",
  "/admin/create-user",
  "/admin/get-user",
  "/admin/impersonate-user",
  "/admin/stop-impersonating",
  "/admin/list-user-sessions",
  "/admin/list-users",
  "/admin/remove-user",
  "/admin/revoke-user-session",
  "/admin/revoke-user-sessions",
  "/admin/set-role",
  "/admin/set-user-password",
  "/admin/update-user",
];

const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

export const auth = betterAuth({
  baseURL: authBaseUrl(),
  trustedOrigins: [
    ...(!isProduction() && e2eBaseUrl() ? [e2eBaseUrl()!] : []),
    // Public pages live on the apex (tiffingrab.ca) while auth stays on app.; the
    // marketing header's useSession call comes from the apex origin.
    ...(cookieDomain() ? [`https://${cookieDomain()}`, `https://health.${cookieDomain()}`] : []),
  ],
  secret: authSecret("auth"),
  // Magic links are invites only, issued server-side (lib/auth/invite-links). Raw org/admin mutation routes would
  // bypass the ceiling, owner and audit rules of the guarded server actions.
  // disabledPaths gates only the HTTP router, so auth.api calls still work.
  disabledPaths: DISABLED_PATHS,
  database: drizzleAdapter(db, {
    provider: "pg",
    // An explicit `schema` overrides db._.fullSchema in @better-auth/drizzle-adapter, so organization/member/invitation
    // must be listed or the org plugin throws "model not found".
    schema: { user: users, account, session, verification, organization, organizationRole, member, invitation, rateLimit },
  }),
  advanced: {
    database: { generateId: false },
    cookiePrefix: AUTH_COOKIE_PREFIX,
    // Trust only cf-connecting-ip (Cloudflare overwrites it). better-auth's default takes the leftmost x-forwarded-for,
    // which a client can spoof, disabling every rate limit.
    // Also keys session.ipAddress for the new-device alert.
    ipAddress: { ipAddressHeaders: trustedIpHeaders() },
    // Unset locally: cookies stay host-only. In prod ("tiffingrab.ca") the session
    // cookie covers the apex public pages and app. alike.
    ...(cookieDomain()
      ? { crossSubDomainCookies: { enabled: true, domain: cookieDomain() } }
      : {}),
  },
  // Workers isolates share nothing, so counters go to the rate_limit table there.
  rateLimit: { storage: isWorkers() ? "database" : "memory" },
  // freshAge: the 24h default is too long for change-email / delete-user on a walked-away browser.
  // cookieCache keeps user additionalFields (role, publicId) but not session ones; if publicId ever goes missing on a
  // cache hit, disable it.
  session: {
    expiresIn: SESSION_MAX_AGE_S,
    freshAge: 60 * 60,
    cookieCache: { enabled: true, strategy: "compact", maxAge: 5 * 60 },
  },
  emailAndPassword: {
    enabled: true,
    password: betterAuthPassword,
    // Enforced on sign-up / change / reset only — never on sign-in, so raising
    // this cannot lock out an existing account with a shorter password.
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
    // better-auth mounts /sign-up/email whenever email+password is on; accounts are provisioned only by /subscribe's
    // email step or an admin.
    disableSignUp: true,
    // Gates sign-in only (checkout takes no session). better-auth skips it on /sign-in/email-otp, so the
    // session.create.before hook is the real enforcement.
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    // An invited staff account starts with passwordSet=false and no credential;
    // completing the OTP reset is them choosing a password. Without this they are
    // bounced to /set-password forever.
    onPasswordReset: async ({ user }) => {
      try {
        await db.update(users).set({ passwordSet: true }).where(eq(users.id, BigInt(user.id)));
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
      // Checkout and invite accounts are often unverified, so Google links onto them anyway. That needs the guard
      // Better Auth skips here: a password planted on an unverified account must not survive.
      // See googleAccountHooks below.
      requireLocalEmailVerified: false,
    },
  },
  // No implicit sign-up: /login only signs in (an unknown Google address is
  // sent on to /subscribe); /subscribe passes requestSignUp, the same public
  // sign-up createCheckoutAccount already offers. Off without the keys.
  socialProviders: googleSocialProviders({ allowSignUp: true }),
  emailVerification: {
    sendOnSignUp: true,
    // Re-send the link when a blocked user tries to sign in. Without this a
    // never-verified account gets a bare 403 with no way to trigger a new mail —
    // a dead end, since the original link expires.
    sendOnSignIn: true,
    // Clicking the verify link signs the user in — checkout onboarding relies on
    // this to land a brand-new customer on /set-password with a live session.
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendVerification(user, url);
    },
  },
  user: {
    // BA's createdAt/updatedAt must point at the bauth_* timestamp columns, not
    // the house bigint epoch-ms created_at/updated_at columns.
    fields: { createdAt: "bauthCreatedAt", updatedAt: "bauthUpdatedAt" },
    additionalFields: {
      role: { type: "string", required: false, defaultValue: Role.USER, input: false },
      publicId: { type: "string", required: false, input: false },
      // Platform-wide override role (e.g. "super_admin"), separate from the
      // per-org `member.role`. See @foundry/auth resolveVisibleOrgIds — this is
      // the ONLY bypass of membership-scoped visibility, and it's audited.
      platformRole: { type: "string", required: false, defaultValue: null, input: false },
    },
  },
  plugins: [
    // Deliberately no phoneNumber / username / anonymous plugins: each mounts live sign-in endpoints nothing calls. The
    // `phone` and `username` columns are app data, written through usersService.

    emailOTP({
      otpLength: OTP_LENGTH,
      expiresIn: OTP_TTL_SECONDS,
      allowedAttempts: 5,
      storeOTP: "hashed",
      // Without this /sign-in/email-otp creates an account for any address that can receive a code;
      // emailAndPassword.disableSignUp does not cover it.
      disableSignUp: true,
      changeEmail: { enabled: true, verifyCurrentEmail: true },
      sendVerificationOTP: async ({ email, otp, type }, ctx) => {
        // Same header the rate limiter trusts (advanced.ipAddress above).
        await sendAuthOtp(email, otp, type, ctx?.request?.headers.get(trustedIpHeaders()[0]) ?? null);
      },
    }),
    // Invite links (staff + customer). One click signs the invitee in, so no
    // code to type. Single-use (consumed on first verify) and stored hashed;
    // 7 days to match the invitation expiry the staff email promises.
    magicLink({
      disableSignUp: true,
      storeToken: "hashed",
      expiresIn: 7 * 24 * 60 * 60,
      sendMagicLink: async ({ email, url, metadata }) => {
        await sendInviteLinkEmail(email, url, metadata);
      },
    }),
    // createUser and setUserPassword only: users.status is the single sign-in switch and softDelete the only delete.
    // No adminClient(): it would pull server-only @foundry/auth into the browser bundle.
    adminPlugin({ ac, roles, defaultRole: Role.USER, adminRoles: [Role.ADMIN] }),
    createOrganizationPlugin({
      db: db as unknown as Parameters<typeof createOrganizationPlugin>[0]["db"],
      organizationTable: organization,
      eq,
      ac,
      roles: orgRoles,
      dynamicAccessControl: { enabled: true, maximumRolesPerOrganization: 20 },
      allowUserToCreateOrganization: () => false,
      // No sendInvitationEmail: the invite mail carries a magic link, which needs
      // auth.api — unreachable from inside this config. Every createInvitation
      // caller sends it via sendStaffInviteLink instead.
    }),
    ...(turnstileKeys()
      ? [captcha({ provider: "cloudflare-turnstile", secretKey: turnstileKeys()!.secretKey, endpoints: CAPTCHA_ENDPOINTS })]
      : []),
    ...googleOneTapPlugins(),
    nextCookies(),
  ],
  // Fires for every session delete (sign-out, password-reset revoke, admin revoke).
  databaseHooks: {
    // changeEmail and other Better Auth user writes bypass usersService; keep group send lists in step.
    user: {
      create: {
        // Better Auth creates users (invites, sign-up) without going through usersService.
        after: async () => {
          await invalidateAssignableStaff();
        },
      },
      update: {
        after: async (u) => {
          // Better Auth writes role changes (admin plugin) without going through usersService.
          await invalidateAssignableStaff();
          try {
            const { syncGroupsForUser } = await import("@/lib/customer-groups/customer-groups.service");
            await syncGroupsForUser(BigInt(u.id));
          } catch (e) {
            log.error({ err: e }, "group list sync after user update failed");
          }
        },
      },
    },
    // Linking Google to an existing account does not copy the photo, and updateUserInfoOnLink would overwrite the name,
    // which carries delivery details like "unit 1703".
    // Google tokens are never stored: nothing calls a Google API.
    account: googleAccountHooks({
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
      // Only `active` accounts get a session; existing sessions are re-checked on the read path (requireActiveUser).
      create: {
        before: async (sess) => {
          const [u] = await db
            .select({ status: users.status, emailVerified: users.emailVerified })
            .from(users)
            .where(eq(users.id, BigInt(sess.userId as string)))
            .limit(1);
          if (u && u.status !== "active") {
            throw new APIError("FORBIDDEN", { message: "This account is not active. Contact support." });
          }
          // requireEmailVerification misses the emailOTP sign-in route; gating session creation covers every method.
          // No lockout loop: routes that verify and open a session write emailVerified first.
          if (u && !u.emailVerified) {
            throw new APIError("FORBIDDEN", {
              message: "Verify your email address first — check your inbox (and spam folder) for the link.",
            });
          }
        },
        // Referral: a share-link or signup code attaches at the friend's sign-in,
        // never at provisioning, so accounts that never sign in can't be referred.
        // attachReferral re-checks eligibility; a failure must not block sign-in.
        after: async (sess, ctx) => {
          try {
            // Lazy: referrals.service -> app-settings -> session-service -> this module.
            const { attachOnSignIn } = await import("@/lib/referrals/referrals.service");
            await attachOnSignIn(BigInt(sess.userId as string), ctx?.headers ?? ctx?.request?.headers);
          } catch (err) {
            log.error({ err }, "referral attach failed");
          }
        },
      },
      delete: {
        after: async (sess) => {
          try {
            const [user] = await db
              .select({ publicId: users.publicId })
              .from(users)
              .where(eq(users.id, BigInt(sess.userId as string)))
              .limit(1);
            await recordAudit({
              entity: "auth",
              entityPublicId: user?.publicId ?? sess.userId,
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
  // newSession is set only on success; ctx.context.returned is an APIError on failure.
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const failed = ctx.context.returned instanceof APIError;
      const path = signInPath(ctx.path, ctx.params);

      // "Welcome back, Vijay" on the next visit to /login, whatever the method.
      // Readable by the page (not httpOnly): it holds no token, see @foundry/auth last-user.
      const fresh = ctx.context.newSession;
      if (!failed && fresh) {
        const value = encodeLastUser(path, fresh.user);
        if (value) {
          ctx.setCookie(LAST_USER_COOKIE, value, lastUserCookieOptions());
        }
      }

      // Mapped auth events go to the app's audit_log. Placed before the early returns so nothing downstream can skip
      // it.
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

      if (ctx.path === "/email-otp/reset-password" || ctx.path === "/change-password") {
        if (failed) return;
        try {
          const body = ctx.body as { email?: string } | undefined;
          const sessionEmail = (ctx.context as { session?: { user?: { email?: string } } }).session?.user?.email;
          await notifyPasswordChanged(body?.email ?? sessionEmail ?? null);
        } catch (e) {
          log.error({ err: e }, "password-changed email hook failed");
        }
        return;
      }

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
        // New-device sign-in alert (best-effort; skips known IPs). Not for an
        // emailed code or invite link: reading that mail already proves the inbox.
        if (method === "email" || method === "google") try {
          const s = newSession.session as { userId: string; ipAddress?: string | null; userAgent?: string | null };
          await notifyNewLoginIfNewDevice({
            userId: String(s.userId),
            email: newSession.user.email,
            ip: s.ipAddress,
            userAgent: s.userAgent,
          });
        } catch (e) {
          log.error({ err: e }, "new-login email hook failed");
        }
        return;
      }

      if (ctx.context.returned instanceof APIError && method !== "google") {
        // Login failed — log the attempted identifier (never the password).
        try {
          const body = ctx.body as { email?: string } | undefined;
          const identifier = body?.email ?? "unknown";
          await recordAudit({
            entity: "auth",
            entityPublicId: identifier,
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
