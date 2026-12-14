import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import type { IntegrationsConfig } from "@foundry/clover";
import type { PaymentConfig } from "@foundry/payments";
import type { DiscountPolicy } from "../../schema/types";




export const organizationDef = defineTable(
  "organization",
  {
    id: c.id("org"),
    name: c.text("name").notNull(),
    slug: c.string("slug", 255),
    logo: c.text("logo"),
    metadata: c.text("metadata"),
    clientCode: c.string("client_code", 255).notNull(),
    parentOrganizationId: c.string("parent_organization_id", 255).references((): AnyCol => organizationDef.columns.id),
    region: c.text("region"),
    city: c.text("city"),
    address: c.text("address"),
    latitude: c.decimal("latitude", 6),
    longitude: c.decimal("longitude", 6),
    timezone: c.text("timezone"),
    cutoffHour: c.int("cutoff_hour"),
    defaultMaxPauses: c.int("default_max_pauses"),
    defaultMaxPauseDaysTotal: c.int("default_max_pause_days_total"),
    defaultMaxPauseStretchDays: c.int("default_max_pause_stretch_days"),
    currency: c.text("currency"),
    defaultCountry: c.text("default_country"),
    leadAssignment: c.json("lead_assignment"),
    mealTypes: c.json("meal_types"),
    discountPolicy: c.json<DiscountPolicy>("discount_policy"),
    paymentConfig: c.json<PaymentConfig>("payment_config"),
    integrationsConfig: c.json<IntegrationsConfig>("integrations_config"),
    maxWalletBalance: c.int("max_wallet_balance"),
    isDefaultLocation: c.bool("is_default_location").notNull().default(false),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    unique("organization_client_code_unique").on(t.clientCode),
    index("organization_parent_idx").on(t.parentOrganizationId),
    unique("organization_slug_uq").on(t.slug),
  ],
);

export const memberDef = defineTable(
  "member",
  {
    id: c.id("mem"),
    organizationId: c.string("organization_id", 255),
    userId: c.ref("user_id"),
    role: c.text("role").notNull(),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    unique("member_org_user_unique").on(t.organizationId, t.userId),
    index("member_user_idx").on(t.userId),
  ],
);

export const invitationDef = defineTable(
  "invitation",
  {
    id: c.id("inv"),
    organizationId: c.string("organization_id", 255),
    email: c.string("email", 255).notNull(),
    role: c.text("role"),
    status: c.string("status", 64).$type<(typeof invitationStatus.enumValues)[number]>().notNull().default("pending"),
    expiresAt: c.timestamp("expires_at").notNull(),
    inviterId: c.ref("inviter_id"),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index("invitation_org_idx").on(t.organizationId),
    index("invitation_email_idx").on(t.email),
    check("invitation_status_enum", (t) => oneOf(t.status, invitationStatus.enumValues)),
  ],
);

export const organizationRoleDef = defineTable(
  "organization_role",
  {
    id: c.id("org"),
    organizationId: c.string("organization_id", 255),
    role: c.string("role", 255).notNull(),
    permission: c.text("permission").notNull(),
    createdAt: c.timestamp("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: c.timestamp("updated_at").notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    unique("organization_role_org_role_unique").on(t.organizationId, t.role),
  ],
);

export const invitationStatus = { enumValues: ["pending", "accepted", "rejected", "canceled"] as const };
