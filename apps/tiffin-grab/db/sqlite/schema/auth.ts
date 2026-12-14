import { index, integer, sqliteTable, text, type AnySQLiteColumn, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { makePublicId, updatableColumns } from "../columns";
import { sql } from "drizzle-orm";

import { deliveryStrategies, addressTags } from "./delivery";

// better-auth (generateId:false) reads these ids as opaque strings and never
// sets them — the DB default fills them. Keep the column text but derive from
// next_id() so every table shares one id scheme instead of stray uuids.
const nextIdText = sql`(next_id())::text`;

export const userRole = sqliteEnum("user_role", ["admin", "member", "user"]);

/**
 * Account lifecycle. Only `active` may sign in. `inactive` = admin-deactivated
 * (reversible); `suspended` = admin-blocked for policy; `deleted` = soft-deleted
 * (hidden from lists, contact anonymized so the email/phone can be reused). We
 * never hard-delete — user rows are referenced across orders/wallet/tickets.
 */
export const userStatus = sqliteEnum("user_status", ["active", "inactive", "suspended", "deleted"]);

/** Supported notification locales. Recipient locale → en fallback at render. */
export const locale = sqliteEnum("locale", ["en", "fr"]);

export const users = sqliteTable(
  "users",
  {
    ...updatableColumns("usr"),
    name: text("name"),
    // Required: email is the login path and the only channel for verification,
    // password reset and security alerts. Enforced here as well as in the
    // services so no caller can create a contactable-by-nothing account.
    email: text("email").notNull(),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
    phoneVerified: integer("phone_verified", { mode: "boolean" }).notNull().default(false),
    image: text("image"),
    phone: text("phone"),
    stripeCustomerId: text("stripe_customer_id").unique(),
    role: userRole("role").notNull().default("user"),
    // Org-independent platform bypass for cross-client visibility. Rare, explicit,
    // audited — see resolveVisibleOrgIds in @foundry/auth. Not a `member` role: it must
    // work for people with zero organization membership rows.
    platformRole: text("platform_role"),
    status: userStatus("status").notNull().default("active"),
    // Referral: own share code (made on first need) and who referred this account.
    // Set once at sign-in, never changed.
    referralCode: text("referral_code").unique(),
    referredByUserId: text("referred_by_user_id").references((): AnySQLiteColumn => users.id),
    pinHash: text("pin_hash"),
    pinAttempts: integer("pin_attempts").notNull().default(0),
    // false = account still on an issued default/temp password and must set its
    // own on first login. Defaults true so existing rows are untouched; only the
    // paths that issue a default password flip it false.
    passwordSet: integer("password_set", { mode: "boolean" }).notNull().default(true),
    // better-auth username plugin: `username` is the normalized (lowercased) unique
    // handle; `displayUsername` preserves the original casing.
    username: text("username").unique(),
    displayUsername: text("display_username"),
    // better-auth anonymous plugin: guest sessions with no PII, linkable later.
    isAnonymous: integer("is_anonymous", { mode: "boolean" }).notNull().default(false),
    isSystem: integer("is_system", { mode: "boolean" }).notNull().default(false),
    addressLine: text("address_line"),
    addressUnit: text("address_unit"),
    city: text("city"),
    postalCode: text("postal_code"),
    province: text("province"),
    deliveryStrategyId: text("delivery_strategy_id").references(() => deliveryStrategies.id),
    addressTagId: text("address_tag_id").references(() => addressTags.id),
    dietaryNotes: text("dietary_notes"),
    allergens: text("allergens"),
    deliveryNotes: text("delivery_notes"),
    notifyEmail: integer("notify_email", { mode: "boolean" }).notNull().default(true),
    notifySms: integer("notify_sms", { mode: "boolean" }).notNull().default(false),
    locale: locale("locale").notNull().default("en"),
    // Declared by the better-auth admin plugin and never written by this app —
    // users.status is the only sign-in switch (see the session.create.before hook).
    // Present so the drizzle adapter can resolve every field the plugin declares.
    banned: integer("banned", { mode: "boolean" }).default(false),
    banReason: text("ban_reason"),
    banExpires: integer("ban_expires", { mode: "timestamp_ms" }),
    bauthCreatedAt: integer("bauth_created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    bauthUpdatedAt: integer("bauth_updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    uniqueIndex("users_phone_unique").on(t.phone).where(sql`${t.phone} is not null`),
    index("users_created_idx").on(t.createdAt),
    index("users_address_tag_idx").on(t.addressTagId),
    index("users_delivery_strategy_idx").on(t.deliveryStrategyId),
  ],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey().default(nextIdText),
    publicId: text("public_id").notNull().unique().$defaultFn(makePublicId("ses")),
    appId: text("app_id").notNull().default(sql`current_app_id()`),
    token: text("token").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    // Declared by the admin plugin's schema; impersonation is not enabled here.
    impersonatedBy: text("impersonated_by"),
    // Written by setActiveOrganization (the OrgSwitcher); declared by the organization plugin. No FK.
    activeOrganizationId: text("active_organization_id"),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`)
      .$onUpdate(() => new Date()),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey().default(nextIdText),
    publicId: text("public_id").notNull().unique().$defaultFn(makePublicId("act")),
    appId: text("app_id").notNull().default(sql`current_app_id()`),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`)
      .$onUpdate(() => new Date()),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey().default(nextIdText),
    publicId: text("public_id").notNull().unique().$defaultFn(makePublicId("ver")),
    appId: text("app_id").notNull().default(sql`current_app_id()`),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`)
      .$onUpdate(() => new Date()),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);
