import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { COUPON_KINDS } from "../../schema/types";
import { usersDef } from "./auth";
import { organizationDef } from "./organizations";
import { customerGroupsDef } from "./customer-groups";
import { ordersDef, paymentsDef } from "./orders";

export type CouponConfig =
  | { kind: "percentage" }
  | { kind: "fixed" }
  | { kind: "free_delivery" }
  | { kind: "first_order"; mode: "percentage" | "fixed" }
  | { kind: "rep_daily" }
  | { kind: "rep_code" };

export const couponsDef = defineTable(
  "coupons",
  {
    ...c.updatable("cpn"),
    publicId: c.alias("public_id", "id"),
    code: c.string("code", 255).notNull(),
    kind: c.string("kind", 64).$type<(typeof couponKind.enumValues)[number]>().notNull(),
    name: c.text("name").notNull(),
    description: c.text("description"),
    valuePct: c.decimal("value_pct", 2),
    valueAmount: c.decimal("value_amount", 2),
    capPct: c.decimal("cap_pct", 2),
    capAmount: c.decimal("cap_amount", 2),
    minSubtotal: c.decimal("min_subtotal", 2),
    maxRedemptions: c.int("max_redemptions"),
    maxPerUser: c.int("max_per_user"),
    redemptionCount: c.int("redemption_count").notNull().default(0),
    stackable: c.bool("stackable").notNull().default(false),
    autoApply: c.bool("auto_apply").notNull().default(false),
    visible: c.bool("visible").notNull().default(true),
    planTypes: c.json<string[]>("plan_types").notNull().default([]),
    allowedPaymentMethods: c.json<string[]>("allowed_payment_methods").notNull().default([]),
    startsAt: c.time("starts_at"),
    expiresAt: c.time("expires_at"),
    ownerUserId: c.ref("owner_user_id").references(() => usersDef.columns.id),
    istDate: c.string("ist_date", 255),
    active: c.bool("active").notNull().default(true),
    config: c.json<CouponConfig>("config"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
    customerGroupId: c.ref("customer_group_id").references(() => customerGroupsDef.columns.id),
  },
  (t) => [
    index("coupons_kind_active_idx").on(t.kind, t.active),
    index("coupons_code_upper_idx").on((t) => sql`upper(${t.code})`),
    unique("coupons_rep_daily_unique")
    .on(t.ownerUserId, t.istDate)
    .where((t) => sql`${t.kind} = 'rep_daily'`),
    check("coupons_kind_enum", (t) => oneOf(t.kind, couponKind.enumValues)),
    unique("coupons_code_uq").on(t.code),
  ],
);

export const couponRedemptionsDef = defineTable(
  "coupon_redemptions",
  {
    ...c.base("cpr"),
    publicId: c.alias("public_id", "id"),
    couponId: c.ref("coupon_id").notNull().references(() => couponsDef.columns.id),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id),
    redeemedBy: c.ref("redeemed_by").references(() => usersDef.columns.id),
    amountApplied: c.decimal("amount_applied", 2).notNull(),
    context: c.json("context"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("coupon_redemptions_coupon_idx").on(t.couponId),
    index("coupon_redemptions_user_idx").on(t.userId),
    index("coupon_redemptions_order_idx").on(t.orderId),
    index("coupon_redemptions_organization_idx").on(t.organizationId),
    index("coupon_redemptions_redeemed_by_idx").on(t.redeemedBy),
  ],
);

export const ledgerEntriesDef = defineTable(
  "ledger_entries",
  {
    ...c.base("led"),
    publicId: c.alias("public_id", "id"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    orderId: c.ref("order_id").references(() => ordersDef.columns.id),
    paymentId: c.ref("payment_id").references(() => paymentsDef.columns.id),
    direction: c.string("direction", 64).$type<(typeof ledgerDirection.enumValues)[number]>().notNull(),
    type: c.string("type", 64).$type<(typeof ledgerEntryType.enumValues)[number]>().notNull(),
    amount: c.decimal("amount", 2).notNull(),
    memo: c.text("memo"),
    providerEventId: c.string("provider_event_id", 255),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    unique("ledger_provider_event_idx").on(t.providerEventId),
    index("ledger_entries_user_created_idx").on(t.userId, t.createdAt),
    index("ledger_entries_order_idx").on(t.orderId),
    index("ledger_entries_organization_idx").on(t.organizationId),
    index("ledger_entries_payment_idx").on(t.paymentId),
    check("ledger_entries_direction_enum", (t) => oneOf(t.direction, ledgerDirection.enumValues)),
    check("ledger_entries_type_enum", (t) => oneOf(t.type, ledgerEntryType.enumValues)),
  ],
);

export const couponKind = { enumValues: COUPON_KINDS };
export const ledgerDirection = { enumValues: ["debit", "credit"] as const };
export const ledgerEntryType = { enumValues: ["payment", "refund", "discount", "adjustment"] as const };
