import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { deliveryStrategiesDef, addressTagsDef } from "./shared";



export const usersDef = defineTable(
  "users",
  {
    ...c.updatable("usr"),
    publicId: c.alias("public_id", "id"),
    name: c.text("name"),
    email: c.string("email", 255).notNull(),
    emailVerified: c.bool("email_verified").notNull().default(false),
    phoneVerified: c.bool("phone_verified").notNull().default(false),
    image: c.text("image"),
    phone: c.string("phone", 255),
    stripeCustomerId: c.string("stripe_customer_id", 255),
    role: c.string("role", 64).$type<(typeof userRole.enumValues)[number]>().notNull().default("user"),
    platformRole: c.text("platform_role"),
    status: c.string("status", 64).$type<(typeof userStatus.enumValues)[number]>().notNull().default("active"),
    referralCode: c.string("referral_code", 255),
    referredByUserId: c.ref("referred_by_user_id").references((): AnyCol => usersDef.columns.id),
    pinHash: c.text("pin_hash"),
    pinAttempts: c.int("pin_attempts").notNull().default(0),
    passwordSet: c.bool("password_set").notNull().default(true),
    username: c.string("username", 255),
    displayUsername: c.text("display_username"),
    isAnonymous: c.bool("is_anonymous").notNull().default(false),
    isSystem: c.bool("is_system").notNull().default(false),
    addressLine: c.text("address_line"),
    addressUnit: c.text("address_unit"),
    city: c.text("city"),
    postalCode: c.text("postal_code"),
    province: c.text("province"),
    deliveryStrategyId: c.ref("delivery_strategy_id").references(() => deliveryStrategiesDef.columns.id),
    addressTagId: c.ref("address_tag_id").references(() => addressTagsDef.columns.id),
    dietaryNotes: c.text("dietary_notes"),
    allergens: c.text("allergens"),
    deliveryNotes: c.text("delivery_notes"),
    notifyEmail: c.bool("notify_email").notNull().default(true),
    notifySms: c.bool("notify_sms").notNull().default(false),
    locale: c.string("locale", 64).$type<(typeof locale.enumValues)[number]>().notNull().default("en"),
    banned: c.bool("banned").default(false),
    banReason: c.text("ban_reason"),
    banExpires: c.timestamp("ban_expires"),
    bauthCreatedAt: c.timestamp("bauth_created_at").notNull().$defaultFn(() => new Date()),
    bauthUpdatedAt: c.timestamp("bauth_updated_at").notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index("users_public_id_idx").on(t.publicId),
    unique("users_email_unique").on(t.email),
    unique("users_phone_unique").on(t.phone).where((t) => sql`${t.phone} is not null`),
    index("users_created_idx").on(t.createdAt),
    index("users_address_tag_idx").on(t.addressTagId),
    index("users_delivery_strategy_idx").on(t.deliveryStrategyId),
    check("users_role_enum", (t) => oneOf(t.role, userRole.enumValues)),
    check("users_status_enum", (t) => oneOf(t.status, userStatus.enumValues)),
    check("users_locale_enum", (t) => oneOf(t.locale, locale.enumValues)),
    unique("users_stripeCustomerId_uq").on(t.stripeCustomerId),
    unique("users_referralCode_uq").on(t.referralCode),
    unique("users_username_uq").on(t.username),
  ],
);

export const sessionDef = defineTable(
  "session",
  {
    id: c.id("ses"),
    publicId: c.alias("public_id", "id"),
    token: c.string("token", 255).notNull(),
    expiresAt: c.timestamp("expires_at").notNull(),
    ipAddress: c.text("ip_address"),
    userAgent: c.text("user_agent"),
    impersonatedBy: c.text("impersonated_by"),
    activeOrganizationId: c.text("active_organization_id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: c.timestamp("updated_at"),
  },
  (t) => [
    index("session_expires_idx").on(t.expiresAt),
    index("session_user_id_idx").on(t.userId),
    unique("session_token_uq").on(t.token),
  ],
);

export const accountDef = defineTable(
  "account",
  {
    id: c.id("acc"),
    publicId: c.alias("public_id", "id"),
    accountId: c.text("account_id").notNull(),
    providerId: c.text("provider_id").notNull(),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    accessToken: c.text("access_token"),
    refreshToken: c.text("refresh_token"),
    idToken: c.text("id_token"),
    accessTokenExpiresAt: c.timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: c.timestamp("refresh_token_expires_at"),
    scope: c.text("scope"),
    password: c.text("password"),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: c.timestamp("updated_at"),
  },
  (t) => [
    index("account_user_id_idx").on(t.userId),
  ],
);

export const verificationDef = defineTable(
  "verification",
  {
    id: c.id("ver"),
    publicId: c.alias("public_id", "id"),
    identifier: c.string("identifier", 255).notNull(),
    value: c.text("value").notNull(),
    expiresAt: c.timestamp("expires_at").notNull(),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: c.timestamp("updated_at"),
  },
  (t) => [
    index("verification_expires_idx").on(t.expiresAt),
    index("verification_identifier_idx").on(t.identifier),
  ],
);

export const userRole = { enumValues: ["admin", "member", "user"] as const };
export const userStatus = { enumValues: ["active", "inactive", "suspended", "deleted"] as const };
export const locale = { enumValues: ["en", "fr"] as const };
