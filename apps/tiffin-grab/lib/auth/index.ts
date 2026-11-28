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
  // Magic links are invites only, issued server-side by lib/auth/invite-links
  // (auth.api calls skip the HTTP router, so they are unaffected). Public
  // sign-in stays email-code / password; an open magic-link route would be a
  // second, unreviewed way to mail a sign-in token to any address.
  // disabledPaths gates only the HTTP router (better-auth api/index.mjs onRequest);
  // server actions call auth.api.* and keep working. Every org/admin mutation below is
  // done through a guarded server action (ceiling, owner and audit rules), so the raw
  // HTTP twins would bypass those rules. Client-used routes (set-active, accept/reject
  // invitation, reads) stay open.
  disabledPaths: DISABLED_PATHS,
  database: drizzleAdapter(db, {
    provider: "pg",
    // organization/member/invitation must be listed too — the organization plugin's
    // own endpoints (acceptInvitation, createInvitation, ...) resolve models through
    // this adapter, and an explicit `schema` here takes precedence over the db's own
    // full schema (see @better-auth/drizzle-adapter's getSchema: `config.schema ||
    // db._.fullSchema`), so an incomplete map throws "model not found" at call time.
    schema: { user: users, account, session, verification, organization, organizationRole, member, invitation, rateLimit },
  }),
  advanced: {
    database: { generateId: false },
    cookiePrefix: AUTH_COOKIE_PREFIX,
    // Trust ONLY the one header the edge sets: cf-connecting-ip, which Cloudflare overwrites on every
    // request. The default is x-forwarded-for, whose leftmost token better-auth takes verbatim, and
    // proxies append to that header, so a client can prepend any value and pick its own bucket.
    // Every rate limit (sign-in 3/10s, OTP 3/60s) keys off this, so a spoofable
    // IP silently disables all of them. Also keys session.ipAddress, which the
    // new-device sign-in alert compares against.
    ipAddress: { ipAddressHeaders: trustedIpHeaders() },
    // Unset locally: cookies stay host-only. In prod ("tiffingrab.ca") the session
    // cookie covers the apex public pages and app. alike.
    ...(cookieDomain()
      ? { crossSubDomainCookies: { enabled: true, domain: cookieDomain() } }
      : {}),
  },
  // Memory is correct for the single Node instance; Workers isolates share
  // nothing, so counters go to the rate_limit table there.
  rateLimit: { storage: isWorkers() ? "database" : "memory" },
  // freshAge gates sensitive endpoints (change-email, delete-user) on a
  // recently-authenticated session. Default is 24h, which is most of a working
  // day against a 30-day session; 1h keeps a walked-away browser from being
  // enough to change the account's email.
  // cookieCache (compact, 5 min) skips a DB round-trip on getSession. User
  // additionalFields (role, publicId) stay on the cached user object; session
  // additionalFields do not. Our getSession still requires publicId — if that
  // ever goes missing on a cache hit, disable this.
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
    // Accounts are provisioned by /subscribe's email step (provisionCustomerByEmail)
    // or by an admin, never by better-auth's own sign-up route.
    // better-auth still mounts /sign-up/email whenever email+password is
    // enabled, and nothing in this app calls it — leaving it open is a second,
    // unvalidated way to create an account that skips every one of those rules.
    disableSignUp: true,
    // A verified email is required to hold a session. This gates SIGN-IN only —
    // checkout takes no session at all, so paying is never blocked by it.
    // better-auth applies this to /sign-in/email but NOT to the emailOTP plugin's
    // /sign-in/email-otp, so the real enforcement is the session.create.before hook
    // below; this flag keeps the per-route error accurate.
    requireEmailVerification: true,
    // Password reset is OTP-based (emailOTP plugin below); no reset links.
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
      // Better Auth's default only links Google onto an account whose email WE
      // already verified. Checkout and admin-invite accounts often are not yet
      // (166 active customers on 2026-10-07), so Google sign-in failed for them.
      // Linking anyway needs the guard Better Auth runs on its own unverified-
      // to-verified paths (email-code sign-in, magic link) but skips here,
      // since its default never links unverified accounts: /signup makes an
      // unverified email+password account, so a stranger could pre-register a
      // victim's address with their own password and the victim's Google
      // sign-in would verify it for them. See account.create.before.
      requireLocalEmailVerified: false,
    },
  },
  // No implicit sign-up: /login only signs in (an unknown Google address is
  // sent on to /subscribe); /subscribe passes requestSignUp, the same public
  // sign-up createCheckoutAccount already offers. Off without the keys.
  socialProviders: googleSocialProviders({ allowSignUp: true }),
  emailVerification: {
    // Every account has an email now, so this always fires on signup.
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
    // Deliberately NO phoneNumber / username / anonymous plugins. Each mounted live
    // sign-in endpoints that nothing in this app ever called — the login form only uses
    // /sign-in/email and /sign-in/email-otp. Unused auth surface is not free: the phone
    // plugin's OTP senders were stubs that logged the code, so a single LOG_LEVEL=debug
    // would have put working sign-in codes into CloudWatch for every user with a phone.
    // Add them back with a real sender, not a stub, if phone or username login is wanted.
    // The `phone` and `username` COLUMNS stay — they are app data (delivery contact,
    // profile handle) and are written through usersService, never through a plugin.

    // Email OTP: 6-digit codes for password reset and email change. Codes are
    // stored hashed and expire in 10 min. The single sendVerificationOTP callback
    // routes each type to the shared @foundry/auth copy via SES.
    emailOTP({
      otpLength: OTP_LENGTH,
      expiresIn: OTP_TTL_SECONDS,
      allowedAttempts: 5,
      storeOTP: "hashed",
      // Without this, /sign-in/email-otp CREATES an account for any address
      // that can receive a code — better-auth's email-otp route falls through
      // to createUser() when the address is unknown and this flag is unset.
      // It is a separate switch from emailAndPassword.disableSignUp, which
      // only covers /sign-up/email. Accounts here are provisioned by checkout
      // or by an admin; nothing may self-register.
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
    // Admin user management — createUser and setUserPassword only. ban/unban,
    // removeUser and impersonation stay unmounted: users.status is the single sign-in
    // switch, softDelete is the only delete, and impersonation needs its own audit
    // story. No adminClient(): it would pull @foundry/auth (server-only, not in
    // transpilePackages) into the browser bundle.
    adminPlugin({ ac, roles, defaultRole: Role.USER, adminRoles: [Role.ADMIN] }),
    // Client hierarchy config lives in @foundry/auth (createOrganizationPlugin) —
    // shared by every Realm app. See foundry/packages/auth/src/organization-plugin.ts.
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
    // Turnstile on code/password endpoints; off until both keys exist (lib/auth/captcha.ts).
    ...(turnstileKeys()
      ? [captcha({ provider: "cloudflare-turnstile", secretKey: turnstileKeys()!.secretKey, endpoints: CAPTCHA_ENDPOINTS })]
      : []),
    // Google One Tap: sign-in only, off without the Google keys.
    ...googleOneTapPlugins(),
    nextCookies(),
  ],
  // databaseHooks.session.delete.after fires for all session deletes (sign-out,
  // revoke-on-password-reset, admin revocation). Querying publicId here costs one
  // extra SELECT per logout; acceptable for best-effort audit.
  // Doc ref: https://www.better-auth.com/docs/concepts/database#database-hooks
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
    // Google sign-up already copies the photo onto the new user. Linking Google to
    // an existing account does not (updateUserInfoOnLink would also overwrite the
    // name, which carries delivery details like "unit 1703"), so fill in the photo
    // only, and only when the account has none.
    //
    // Google's tokens are never stored: nothing here calls a Google API, so
    // keeping access/refresh/id tokens would only be credentials at rest to
    // leak. The photo is read from the ID token before it is dropped.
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
      // Login gate: only `active` accounts may get a session. Fires after the
      // credential/OTP check passes, so a deactivated/suspended/deleted user is
      // authenticated but denied a session. Existing sessions are additionally
      // re-checked in the Node getSession path (see requireAccountUser).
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
          // Verified-email gate. requireEmailVerification only covers
          // /sign-in/email; the emailOTP plugin's own sign-in route skips it.
          // Enforcing on session creation catches every method at once, including
          // any plugin added later.
          //
          // Safe against a lockout loop: every better-auth route that both
          // verifies and opens a session (/verify-email, /sign-in/email-otp,
          // /email-otp/reset-password) writes emailVerified BEFORE creating the
          // session, so the user is already verified by the time this runs.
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
  // hooks.after fires after the endpoint runs regardless of outcome.
  // ctx.context.newSession is set only on success; ctx.context.returned is an
  // APIError on failure. Phone number body field is `phoneNumber`, not `phone`.
  // Doc ref: https://www.better-auth.com/docs/concepts/hooks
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

      // Security audit: every mapped auth event lands in the SAME append-only
      // audit_log as the rest of the app, via the shared vocabulary in
      // @foundry/auth. Sign-in/out keep their dedicated operations below; this
      // covers password changes, resets, verification, revocations, deletion.
      // Placed before the early returns so nothing downstream can skip it.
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

      // Password changed — OTP reset (body carries email) or authenticated change
      // (email from the session). Fire the security alert on success only.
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

      // Every sign-in method is audited; "email" (password) keeps its old label.
      const method = SIGN_IN_METHOD[path];
      if (!method) return;
      const newSession = ctx.context.newSession;

      if (newSession) {
        // Login succeeded — user.publicId is the additionalField usr_…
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
