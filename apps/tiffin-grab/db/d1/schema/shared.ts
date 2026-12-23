// Tables the shared Postgres factories create (db/schema/{addresses,delivery,wallet,files,discounts,shortlinks}.ts),
// rebuilt from the dialect-neutral column sets in each @foundry package. Hand written: the codemod cannot see inside a factory.
import { addressColumns } from "@foundry/address/columns";
import {
  addressTagColumns,
  deliveryChargeConfigColumns,
  deliveryStrategyColumns,
  deliveryStrategyConnectionColumns,
  deliveryStrategyGroupColumns,
  deliveryTypeColumns,
  deliveryZoneColumns,
  deliveryZoneTypeColumns,
} from "@foundry/delivery/columns";
import { c, check, defineTable, index, oneOf, unique, type AnyCol } from "@foundry/database/factory";
import { reviewNudgeColumns } from "@foundry/google-reviews/columns";
import { shortLinkColumns } from "@foundry/shortlinks/columns";
import {
  fileSystemColumns,
  filesAccessPathColumns,
  filesSecuredAccessKeyColumns,
} from "@foundry/storage/columns";
import { coinRateColumns, eventPayoutColumns, walletLedgerColumns } from "@foundry/wallet/columns";
import { sql } from "drizzle-orm";
import { usersDef } from "./auth";
import { ordersDef } from "./orders";
import { organizationDef } from "./organizations";
import { ledgerDirection } from "./coupons";
import { appEvent } from "./wallet";

const org = () => c.ref("organization_id").references(() => organizationDef.columns.id);
const alias = () => ({ publicId: c.alias("public_id", "id") });

export const deliveryZonesDef = defineTable(
  "delivery_zones",
  { ...c.updatable("zon"), ...alias(), ...deliveryZoneColumns(), organizationId: org() },
  (t) => [
    check("delivery_zones_shape_check", (x) => sql`(${x.radiusKm} IS NULL) <> (json_array_length(${x.postalPrefixes}) = 0)`),
  ],
);

export const deliveryTypesDef = defineTable(
  "delivery_types",
  { ...c.updatable("dty"), ...alias(), ...deliveryTypeColumns(), organizationId: org() },
  (t) => [unique("delivery_types_key_unique").on(t.key)],
);

export const deliveryZoneTypesDef = defineTable(
  "delivery_zone_types",
  {
    ...c.updatable("dzt"),
    ...alias(),
    ...deliveryZoneTypeColumns(),
    zoneId: c.ref("zone_id").notNull().references(() => deliveryZonesDef.columns.id),
    typeId: c.ref("type_id").notNull().references(() => deliveryTypesDef.columns.id),
  },
  (t) => [
    unique("delivery_zone_types_zone_type_unique").on(t.zoneId, t.typeId),
    index("delivery_zone_types_type_idx").on(t.typeId),
  ],
);

export const deliveryChargeConfigsDef = defineTable(
  "delivery_charge_configs",
  { ...c.updatable("dcc"), ...alias(), ...deliveryChargeConfigColumns(), organizationId: org() },
  (t) => [index("delivery_charge_configs_org_idx").on(t.organizationId)],
);

export const deliveryStrategyGroupsDef = defineTable(
  "delivery_strategy_groups",
  { ...c.updatable("dsg"), ...alias(), ...deliveryStrategyGroupColumns(), organizationId: org() },
  (t) => [
    index("delivery_strategy_groups_active_idx").on(t.active),
    index("delivery_strategy_groups_org_idx").on(t.organizationId),
  ],
);

export const deliveryStrategyConnectionsDef = defineTable(
  "delivery_strategy_connections",
  {
    ...c.updatable("dcn"),
    ...alias(),
    ...deliveryStrategyConnectionColumns(),
    groupId: c.ref("group_id").notNull().references(() => deliveryStrategyGroupsDef.columns.id),
    organizationId: org(),
  },
  (t) => [
    index("delivery_strategy_connections_group_idx").on(t.groupId),
    index("delivery_strategy_connections_org_idx").on(t.organizationId),
  ],
);

export const deliveryStrategiesDef = defineTable(
  "delivery_strategies",
  {
    ...c.updatable("dsp"),
    ...alias(),
    ...deliveryStrategyColumns(),
    groupId: c.ref("group_id").references(() => deliveryStrategyGroupsDef.columns.id),
    connectionId: c.ref("connection_id").references(() => deliveryStrategyConnectionsDef.columns.id, { onDelete: "set null" }),
    organizationId: org(),
  },
  (t) => [
    unique("delivery_strategies_group_name_unique").on(t.groupId, t.name),
    index("delivery_strategies_group_idx").on(t.groupId),
    index("delivery_strategies_connection_idx").on(t.connectionId),
    index("delivery_strategies_active_idx").on(t.active),
    index("delivery_strategies_org_idx").on(t.organizationId),
  ],
);

export const addressTagsDef = defineTable(
  "address_tags",
  { ...c.updatable("atg"), ...alias(), ...addressTagColumns(), organizationId: org() },
  (t) => [
    unique("address_tags_name_unique").on(t.name),
    index("address_tags_active_idx").on(t.active),
    index("address_tags_org_idx").on(t.organizationId),
  ],
);

export const customerAddressesDef = defineTable(
  "customer_addresses",
  {
    ...c.updatable("adr"),
    ...alias(),
    ...addressColumns(),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    organizationId: org(),
    addressTagId: c.ref("address_tag_id").references(() => addressTagsDef.columns.id),
    deliveryStrategyId: c.ref("delivery_strategy_id").references(() => deliveryStrategiesDef.columns.id),
    // Picked strategy options, at most one per strategy group. No FK on arrays; options are soft-deleted.
    deliveryStrategyIds: c.json<string[]>("delivery_strategy_ids").notNull().default([]),
    deliveryTagId: c.ref("delivery_tag_id").references(() => deliveryStrategyGroupsDef.columns.id),
  },
  (t) => [
    index("customer_addresses_address_tag_idx").on(t.addressTagId),
    index("customer_addresses_delivery_strategy_idx").on(t.deliveryStrategyId),
    unique("customer_addresses_one_default")
      .on(t.userId)
      .where((x) => sql`${x.isDefault} AND ${x.archivedAt} IS NULL`),
    index("customer_addresses_user_idx").on(t.userId),
    index("customer_addresses_org_idx").on(t.organizationId),
  ],
);

export const walletLedgerDef = defineTable(
  "wallet_ledger",
  {
    ...c.base("wlt"),
    ...alias(),
    ...walletLedgerColumns(),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    orderId: c.ref("order_id").references(() => ordersDef.columns.id),
  },
  (t) => [
    check("wallet_ledger_direction_check", (x) => oneOf(x.direction, ledgerDirection.enumValues)),
    check("wallet_ledger_event_type_check", (x) => sql`${x.eventType} IS NULL OR ${oneOf(x.eventType, appEvent.enumValues)}`),
    index("wallet_user_created_idx").on(t.userId, t.createdAt),
    index("wallet_reserved_until_idx").on(t.reservedUntil),
    unique("wallet_earn_idempotent_idx").on(t.sourceType, t.sourceId, t.eventType),
    index("wallet_order_idx").on(t.orderId),
  ],
);

export const eventPayoutDef = defineTable(
  "event_payout",
  { ...c.updatable("evp"), ...alias(), ...eventPayoutColumns() },
  (t) => [
    unique("event_payout_event_type_unique").on(t.eventType),
    check("event_payout_event_type_check", (x) => oneOf(x.eventType, appEvent.enumValues)),
  ],
);

export const coinRateDef = defineTable(
  "coin_rate",
  { ...c.base("cnr"), ...alias(), ...coinRateColumns() },
  (t) => [index("coin_rate_currency_created_idx").on(t.currency, t.createdAt)],
);

export const fileSystemDef = defineTable(
  "files_file_system",
  {
    ...c.updatable("fsy"),
    ...alias(),
    ...fileSystemColumns(),
    parentId: c.ref("parent_id").references((): AnyCol => fileSystemDef.columns.id, { onDelete: "cascade" }),
  },
  (t) => [
    index("idx_fs_rtype_ftype_parent").on(t.resourceType, t.fileType, t.parentId),
    index("idx_fs_rtype_ftype").on(t.resourceType, t.fileType),
    index("idx_fs_path").on(t.path),
    index("idx_fs_parent").on(t.parentId),
  ],
);

export const filesAccessPathDef = defineTable("files_access_path", {
  ...c.updatable("fap"),
  ...alias(),
  ...filesAccessPathColumns(),
});

export const filesSecuredAccessKeyDef = defineTable(
  "files_secured_access_key",
  { ...c.updatable("fsk"), ...alias(), ...filesSecuredAccessKeyColumns() },
  (t) => [unique("files_secured_access_key_access_key_unique").on(t.accessKey)],
);

export const DISCOUNT_KINDS = ["delivery", "duration", "meal_size", "waiver_delivery", "waiver_base", "waiver_strategy", "waiver_tax"] as const;
export const discountKind = { enumValues: DISCOUNT_KINDS };

// Same shape as makeDiscountTables in @foundry/discounts/schema with TiffinGrab's kinds and `food_category`.
export const discountsDef = defineTable(
  "discounts",
  {
    ...c.updatable("dsc"),
    ...alias(),
    key: c.string("key", 255).notNull(),
    name: c.text("name").notNull(),
    kind: c.string("kind", 64).$type<(typeof DISCOUNT_KINDS)[number]>().notNull(),
    targetId: c.ref("target_id"),
    percent: c.decimal("percent", 2).notNull(),
    active: c.bool("active").notNull().default(true),
    startsAt: c.time("starts_at"),
    endsAt: c.time("ends_at"),
    minWeeks: c.int("min_weeks"),
    minEatingDays: c.int("min_eating_days"),
    minTiffins: c.int("min_tiffins"),
    amount: c.decimal("amount", 2),
    organizationId: org(),
    foodCategory: c.text("food_category").notNull().default("tiffin"),
  },
  (t) => [
    unique("discounts_key_unique").on(t.key),
    check("discounts_percent_range", (x) => sql`${x.percent} >= 0 AND ${x.percent} <= 10000`),
    check("discounts_kind_check", (x) => oneOf(x.kind, DISCOUNT_KINDS)),
  ],
);

export const shortLinksDef = defineTable(
  "short_links",
  { ...c.updatable("lnk"), ...alias(), ...shortLinkColumns() },
  (t) => [unique("short_links_code_unique").on(t.code)],
);

export const reviewNudgesDef = defineTable(
  "review_nudges",
  { id: c.id("rvn"), ...reviewNudgeColumns() },
  (t) => [unique("review_nudges_email_unique").on(t.email), index("review_nudges_sent_idx").on(t.sentAt)],
);
