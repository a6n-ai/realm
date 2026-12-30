import { sql } from "drizzle-orm";
import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";


export const userRole = { enumValues: ["admin", "member", "user"] } as const;
export const locale = { enumValues: ["en", "fr"] } as const;
export const userStatus = { enumValues: ["active", "inactive", "suspended", "deleted"] } as const;
// Better Auth `rateLimit` model (storage: "database"). Workers isolates share no
// memory, so counters live here. Shape fixed by better-auth core get-tables.

export const accountDef = defineTable(
  "account",
  {
    id: c.id("act"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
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
    updatedAt: c.timestamp("updated_at").notNull().$defaultFn(() => new Date()),
  },
);

export const rateLimitDef = defineTable(
  "rate_limit",
  {
    id: c.id("rat"),
    key: c.string("key").notNull(),
    count: c.int("count").notNull(),
    lastRequest: c.time("last_request").notNull(),
  },
  (d) => [
    unique("rate_limit_key_unique").on(d.key),
  ],
);

export const sessionDef = defineTable(
  "session",
  {
    id: c.id("ses"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    token: c.string("token").notNull(),
    expiresAt: c.timestamp("expires_at").notNull(),
    ipAddress: c.text("ip_address"),
    userAgent: c.text("user_agent"),
    impersonatedBy: c.text("impersonated_by"),
    activeOrganizationId: c.text("active_organization_id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: c.timestamp("updated_at").notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
  },
  (d) => [
    unique("session_token_unique").on(d.token),
    index("session_user_id_idx").on(d.userId),
  ],
);

export const usersDef = defineTable(
  "users",
  {
    id: c.id("usr"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    name: c.text("name"),
    email: c.string("email"),
    emailVerified: c.bool("email_verified").notNull().default(false),
    image: c.text("image"),
    locale: c.string("locale", 64).$type<"en" | "fr">().notNull().default("en"),
    phone: c.text("phone"),
    phoneVerified: c.bool("phone_verified").notNull().default(false),
    role: c.string("role", 64).$type<"admin" | "member" | "user">().notNull().default("user"),
    platformRole: c.text("platform_role"),
    status: c.string("status", 64).$type<"active" | "inactive" | "suspended" | "deleted">().notNull().default("active"),
    passwordSet: c.bool("password_set").notNull().default(false),
    username: c.string("username"),
    displayUsername: c.text("display_username"),
    banned: c.bool("banned").default(false),
    banReason: c.text("ban_reason"),
    banExpires: c.timestamp("ban_expires"),
    bauthCreatedAt: c.timestamp("bauth_created_at").notNull().$defaultFn(() => new Date()),
    bauthUpdatedAt: c.timestamp("bauth_updated_at").notNull().$defaultFn(() => new Date()),
  },
  (d) => [
    check("users_locale_enum", (t) => oneOf(t.locale, ["en","fr"])),
    check("users_role_enum", (t) => oneOf(t.role, ["admin","member","user"])),
    check("users_status_enum", (t) => oneOf(t.status, ["active","inactive","suspended","deleted"])),
    unique("users_email_unique").on(d.email).where((t) => sql`${t.email} is not null`),
    unique("users_username_unique").on(d.username),
    index("users_created_idx").on(d.createdAt),
  ],
);

export const verificationDef = defineTable(
  "verification",
  {
    id: c.id("ver"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    identifier: c.text("identifier").notNull(),
    value: c.text("value").notNull(),
    expiresAt: c.timestamp("expires_at").notNull(),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: c.timestamp("updated_at").notNull().$defaultFn(() => new Date()),
  },
);
