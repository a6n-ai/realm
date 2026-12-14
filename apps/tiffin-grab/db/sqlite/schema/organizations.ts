import { index, integer, real, sqliteTable, text, type AnySQLiteColumn, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { sql } from "drizzle-orm";

import type { IntegrationsConfig } from "@foundry/clover";
import type { PaymentConfig } from "@foundry/payments";
import type { DiscountPolicy } from "./types";
import { users } from "./auth";

const nextIdText = sql`(next_id())::text`;

export const invitationStatus = sqliteEnum("invitation_status", ["pending", "accepted", "rejected", "canceled"]);

// Better Auth `organization` plugin table plus client-hierarchy fields. clientCode is the business identifier
// (URLs, pricing lookups); `slug` stays an auth-routing concern.
export const organization = sqliteTable(
  "organization",
  {
    id: text("id").primaryKey().default(nextIdText),
    name: text("name").notNull(),
    slug: text("slug").unique(),
    logo: text("logo"),
    metadata: text("metadata"),
    clientCode: text("client_code").notNull(),
    // Unused: every organization is an equal client. New rows leave it null.
    parentOrganizationId: text("parent_organization_id").references((): AnySQLiteColumn => organization.id),
    region: text("region"),
    // Structured location for public-site client selection (IP-geolocation
    // default + manual override) and for showing the client on a map.
    // Distinct from `region`, which is freeform.
    city: text("city"),
    address: text("address"),
    latitude: real("latitude"),
    longitude: real("longitude"),
    // App-settings columns per org. db/seed-brand-org.ts fills the default client's; others are left null.
    timezone: text("timezone"),
    cutoffHour: integer("cutoff_hour"),
    defaultMaxPauses: integer("default_max_pauses"),
    defaultMaxPauseDaysTotal: integer("default_max_pause_days_total"),
    defaultMaxPauseStretchDays: integer("default_max_pause_stretch_days"),
    currency: text("currency"),
    defaultCountry: text("default_country"),
    leadAssignment: text("lead_assignment", { mode: "json" }),
    mealTypes: text("meal_types", { mode: "json" }),
    discountPolicy: text("discount_policy", { mode: "json" }).$type<DiscountPolicy>(),
    paymentConfig: text("payment_config", { mode: "json" }).$type<PaymentConfig>(),
    integrationsConfig: text("integrations_config", { mode: "json" }).$type<IntegrationsConfig>(),
    maxWalletBalance: integer("max_wallet_balance"),
    // Fallback target when a request's URL segment matches no organization.clientCode
    // (root domain hit directly, or an unrecognized segment). At most one org should
    // carry this in normal operation — proxy.ts's resolver picks the first if several do.
    isDefaultLocation: integer("is_default_location", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("organization_client_code_unique").on(t.clientCode),
    index("organization_parent_idx").on(t.parentOrganizationId),
  ],
);

export const member = sqliteTable(
  "member",
  {
    id: text("id").primaryKey().default(nextIdText),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("member_org_user_unique").on(t.organizationId, t.userId),
    index("member_user_idx").on(t.userId),
  ],
);

export const invitation = sqliteTable(
  "invitation",
  {
    id: text("id").primaryKey().default(nextIdText),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: invitationStatus("status").notNull().default("pending"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id),
    // better-auth's organization plugin writes createdAt on every invitation;
    // without this column createInvitation throws at the adapter layer.
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [index("invitation_org_idx").on(t.organizationId), index("invitation_email_idx").on(t.email)],
);

// Better Auth organization-plugin dynamic access control: one row per custom role.
export const organizationRole = sqliteTable(
  "organization_role",
  {
    id: text("id").primaryKey().default(nextIdText),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    permission: text("permission").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [uniqueIndex("organization_role_org_role_unique").on(t.organizationId, t.role)],
);
