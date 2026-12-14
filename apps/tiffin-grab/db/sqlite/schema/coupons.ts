import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { baseColumns, updatableColumns } from "../columns";
import { sql } from "drizzle-orm";

import { users } from "./auth";
import { customerGroups } from "./customer-groups";
import { orders, payments } from "./orders";
import { organization } from "./organizations";
import { COUPON_KINDS } from "./types";

export const couponKind = sqliteEnum("coupon_kind", COUPON_KINDS);

export type CouponKind = (typeof couponKind.enumValues)[number];

// The row is discriminated by `kind`; queryable constraints are first-class
// columns, kind-specific non-queryable bits live here.
export type CouponConfig =
  | { kind: "percentage" }
  | { kind: "fixed" }
  | { kind: "free_delivery" }
  | { kind: "first_order"; mode: "percentage" | "fixed" }
  | { kind: "rep_daily" }
  | { kind: "rep_code" };

export const coupons = sqliteTable("coupons", {
  ...updatableColumns("cpn"),
  code: text("code").notNull().unique(),
  kind: couponKind("kind").notNull(),
  name: text("name").notNull(),
  description: text("description"),

  valuePct: text("value_pct"),
  valueAmount: text("value_amount"),

  // rep_daily ceilings (snapshotted at mint)
  capPct: text("cap_pct"),
  capAmount: text("cap_amount"),

  minSubtotal: text("min_subtotal"),
  maxRedemptions: integer("max_redemptions"),
  maxPerUser: integer("max_per_user"),
  redemptionCount: integer("redemption_count").notNull().default(0),
  stackable: integer("stackable", { mode: "boolean" }).notNull().default(false),
  // Auto-applied at checkout when valid (no code needed). Festival/launch promos
  // are just autoApply coupons with a startsAt/expiresAt window — no special kind.
  autoApply: integer("auto_apply", { mode: "boolean" }).notNull().default(false),
  // When false, omitted from customer browse/suggestion lists (checkout
  // "Available for you", home, subscribe). Manual code entry still works if active.
  visible: integer("visible", { mode: "boolean" }).notNull().default(true),
  planTypes: text("plan_types", { mode: "json" }).$type<string[]>().notNull().default([]),
  // Payment methods this coupon is valid with (payment_method ids). Empty = all methods.
  allowedPaymentMethods: text("allowed_payment_methods", { mode: "json" }).$type<string[]>().notNull().default([]),

  // validity window (epoch-ms)
  startsAt: integer("starts_at"),
  expiresAt: integer("expires_at"),

  ownerUserId: text("owner_user_id").references(() => users.id),
  istDate: text("ist_date"),

  active: integer("active", { mode: "boolean" }).notNull().default(true),
  config: text("config", { mode: "json" }).$type<CouponConfig>(),
  organizationId: text("organization_id").references(() => organization.id),
  customerGroupId: text("customer_group_id").references(() => customerGroups.id),
}, (t) => [
  index("coupons_kind_active_idx").on(t.kind, t.active),
  // Code lookups match case-insensitively (promotions/coupons services); without this every check was a full scan.
  index("coupons_code_upper_idx").on(sql`upper(${t.code})`),
  // One rep_daily coupon per rep per allowance day (app-settings timezone; column keeps its ist_date name).
  uniqueIndex("coupons_rep_daily_unique")
    .on(t.ownerUserId, t.istDate)
    .where(sql`${t.kind} = 'rep_daily'`),
]);

export const couponRedemptions = sqliteTable("coupon_redemptions", {
  ...baseColumns("cpr"),
  couponId: text("coupon_id").notNull().references(() => coupons.id),
  userId: text("user_id").notNull().references(() => users.id),
  orderId: text("order_id").notNull().references(() => orders.id),
  redeemedBy: text("redeemed_by").references(() => users.id),
  amountApplied: text("amount_applied").notNull(),
  context: text("context", { mode: "json" }),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("coupon_redemptions_coupon_idx").on(t.couponId),
  index("coupon_redemptions_user_idx").on(t.userId),
  index("coupon_redemptions_order_idx").on(t.orderId),
  index("coupon_redemptions_organization_idx").on(t.organizationId),
  index("coupon_redemptions_redeemed_by_idx").on(t.redeemedBy),
]);

export const ledgerDirection = sqliteEnum("ledger_direction", ["debit", "credit"]);
export const ledgerEntryType = sqliteEnum("ledger_entry_type", ["payment", "refund", "discount", "adjustment"]);

export const ledgerEntries = sqliteTable("ledger_entries", {
  ...baseColumns("led"),
  userId: text("user_id").notNull().references(() => users.id),
  orderId: text("order_id").references(() => orders.id),
  paymentId: text("payment_id").references(() => payments.id),
  direction: ledgerDirection("direction").notNull(),
  type: ledgerEntryType("type").notNull(),
  amount: text("amount").notNull(),
  memo: text("memo"),
  providerEventId: text("provider_event_id"),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  uniqueIndex("ledger_provider_event_idx").on(t.providerEventId),
  index("ledger_entries_user_created_idx").on(t.userId, t.createdAt),
  index("ledger_entries_order_idx").on(t.orderId),
  index("ledger_entries_organization_idx").on(t.organizationId),
  index("ledger_entries_payment_idx").on(t.paymentId),
]);
