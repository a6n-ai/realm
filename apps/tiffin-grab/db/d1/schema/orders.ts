import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { ORDERINGS } from "../../schema/enums";
import { usersDef } from "./auth";
import { plansDef, mealSizesDef, deliveryFrequenciesDef } from "./catalog";
import { deliveryZonesDef, customerAddressesDef, deliveryStrategiesDef, deliveryStrategyGroupsDef, addressTagsDef } from "./shared";
import { organizationDef } from "./organizations";

export type DraftDishPick = { delivery: number; dishId: string; quantity: number };
export type PaymentProof = { path: string; thumbPath?: string; thumbUrl?: string; name: string };
export type AddonRequest = {
  // The quoted price and tax rates: what the customer pays for is what is applied on settle.
  selections: { key: string; qty: number; pricePerTiffin: number }[];
  taxes: { name: string; ratePct: number; amount?: number }[]; // amount: Stripe Tax figure for openTiffins
  openTiffins: number;
  lines: { label: string; amount: number }[];
  addonSubtotal: number;
  taxTotal: number;
  amountDue: number;
  quotedAt: number;
};

export const ordersDef = defineTable(
  "orders",
  {
    ...c.updatable("ord"),
    publicId: c.alias("public_id", "id"),
    userId: c.ref("user_id").references(() => usersDef.columns.id),
    currentOwner: c.ref("current_owner").references(() => usersDef.columns.id),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id),
    mealSizeId: c.ref("meal_size_id").notNull().references(() => mealSizesDef.columns.id),
    frequencyId: c.ref("frequency_id").notNull().references(() => deliveryFrequenciesDef.columns.id),
    persons: c.int("persons").notNull().default(1),
    mealSlots: c.json<string[]>("meal_slots").notNull().default(["lunch"]),
    categoryCounts: c.json<Record<string, number>>("category_counts").notNull().default({}),
    eatingDays: c.json<string[]>("eating_days"),
    includeSaturday: c.bool("include_saturday").notNull().default(false),
    includeSunday: c.bool("include_sunday").notNull().default(false),
    durationWeeks: c.int("duration_weeks").notNull(),
    trialLength: c.int("trial_length"),
    trialWeekdays: c.json<string[]>("trial_weekdays"),
    startDate: c.string("start_date", 10).notNull(),
    tiffinCount: c.int("tiffin_count").notNull(),
    pooledTiffinCount: c.int("pooled_tiffin_count").notNull().default(0),
    complimentaryTiffins: c.int("complimentary_tiffins").notNull().default(0),
    autoMovePaused: c.bool("auto_move_paused").notNull().default(false),
    perTiffinPrice: c.decimal("per_tiffin_price", 2).notNull(),
    pricingSnapshot: c.json("pricing_snapshot").notNull(),
    total: c.decimal("total", 2).notNull(),
    status: c.string("status", 64).$type<(typeof orderStatus.enumValues)[number]>().notNull().default("pending"),
    ordering: c.string("ordering", 64).$type<(typeof orderOrdering.enumValues)[number]>().notNull().default("days"),
    unitsPerDelivery: c.json<number[]>("units_per_delivery"),
    draftDishPicks: c.json<DraftDishPick[]>("draft_dish_picks"),
    deploymentId: c.string("deployment_id", 255).notNull(),
    zoneId: c.ref("zone_id").references(() => deliveryZonesDef.columns.id),
    addressId: c.ref("address_id").references(() => customerAddressesDef.columns.id, { onDelete: "set null" }),
    fullName: c.text("full_name").notNull(),
    addressLine: c.text("address_line").notNull(),
    addressUnit: c.text("address_unit"),
    deliveryInstructions: c.text("delivery_instructions"),
    deliveryCharge: c.decimal("delivery_charge", 2).notNull().default("0.00"),
    deliveryStrategyId: c.ref("delivery_strategy_id").references(() => deliveryStrategiesDef.columns.id),
    deliveryStrategyIds: c.json<string[]>("delivery_strategy_ids").notNull().default([]),
    deliveryTagId: c.ref("delivery_tag_id").references(() => deliveryStrategyGroupsDef.columns.id),
    addressTagId: c.ref("address_tag_id").references(() => addressTagsDef.columns.id),
    city: c.text("city").notNull(),
    postalCode: c.text("postal_code").notNull(),
    latitude: c.real("latitude"),
    longitude: c.real("longitude"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
    lookOutAt: c.time("look_out_at"),
    lookOutBy: c.ref("look_out_by").references(() => usersDef.columns.id),
    lookOutNote: c.text("look_out_note"),
    metaAttribution: c.json<{
    clientIpAddress?: string;
    clientUserAgent?: string;
    fbp?: string;
    fbc?: string;
    eventSourceUrl?: string;
    
    externalId?: string;
    
    utm?: { source?: string; medium?: string; campaign?: string; content?: string; term?: string };
  } | null>("meta_attribution"),
    metaPurchaseEligible: c.bool("meta_purchase_eligible").notNull().default(true),
  },
  (t) => [
    index("orders_public_id_idx").on(t.publicId),
    check("orders_quantity_has_split", (t) => sql`${t.ordering} <> 'quantity' OR coalesce(json_array_length(${t.unitsPerDelivery}), 0) > 0`),
    index("orders_look_out_idx").on(t.lookOutAt).where((t) => sql`${t.lookOutAt} is not null`),
    index("orders_user_created_idx").on(t.userId, t.createdAt),
    index("orders_current_owner_idx").on(t.currentOwner),
    index("orders_organization_idx").on(t.organizationId),
    index("orders_status_created_idx").on(t.status, t.createdAt),
    index("orders_plan_idx").on(t.planId),
    index("orders_zone_idx").on(t.zoneId),
    index("orders_meal_size_idx").on(t.mealSizeId),
    index("orders_frequency_idx").on(t.frequencyId),
    index("orders_delivery_strategy_idx").on(t.deliveryStrategyId),
    index("orders_address_tag_idx").on(t.addressTagId),
    index("orders_delivery_tag_idx").on(t.deliveryTagId),
    index("orders_address_idx").on(t.addressId),
    check("orders_status_enum", (t) => oneOf(t.status, orderStatus.enumValues)),
    check("orders_ordering_enum", (t) => oneOf(t.ordering, orderOrdering.enumValues)),
    unique("orders_deploymentId_uq").on(t.deploymentId),
  ],
);

export const paymentsDef = defineTable(
  "payments",
  {
    ...c.base("pay"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id),
    status: c.string("status", 64).$type<(typeof paymentStatus.enumValues)[number]>().notNull().default("simulated_paid"),
    method: c.string("method", 64).$type<(typeof paymentMethod.enumValues)[number]>().notNull().default("simulated"),
    amount: c.decimal("amount", 2).notNull(),
    capturedAt: c.time("captured_at"),
    reference: c.text("reference"),
    proof: c.json<PaymentProof>("proof"),
    claimedAt: c.time("claimed_at"),
    note: c.text("note"),
    providerRef: c.string("provider_ref", 255),
    providerEventId: c.string("provider_event_id", 255),
    providerCheckedAt: c.time("provider_checked_at"),
    cardBrand: c.text("card_brand"),
    cardLast4: c.text("card_last4"),
    surchargeAmount: c.decimal("surcharge_amount", 2).notNull().default("0.00"),
    taxCalculationId: c.text("tax_calculation_id"),
    taxSource: c.text("tax_source"),
    // 'stripe' | 'fallback' | null

  chargeAttempt: c.int("charge_attempt").notNull().default(0),
    expiresAt: c.time("expires_at"),
    addonRequest: c.json<AddonRequest>("addon_request"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
    metaPurchaseSentAt: c.time("meta_purchase_sent_at"),
  },
  (t) => [
    index("payments_order_status_idx").on(t.orderId, t.status),
    index("payments_public_id_idx").on(t.publicId),
    index("payments_provider_ref_idx").on(t.providerRef),
    unique("payments_provider_event_idx").on(t.providerEventId),
    index("payments_order_idx").on(t.orderId),
    index("payments_organization_idx").on(t.organizationId),
    index("payments_status_idx").on(t.status),
    check("payments_status_enum", (t) => oneOf(t.status, paymentStatus.enumValues)),
    check("payments_method_enum", (t) => oneOf(t.method, paymentMethod.enumValues)),
  ],
);

export const orderAddonsDef = defineTable(
  "order_addons",
  {
    ...c.base("oad"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id, { onDelete: "cascade" }),
    addonKey: c.text("addon_key").notNull(),
    addonName: c.text("addon_name").notNull(),
    category: c.text("category").notNull(),
    planId: c.ref("plan_id").notNull().references(() => plansDef.columns.id),
    fallbackPlanIds: c.json<string[]>("fallback_plan_ids").notNull().default([]),
    tuAmount: c.decimal("tu_amount", 2).notNull(),
    pricePerTiffin: c.decimal("price_per_tiffin", 2).notNull(),
    qty: c.int("qty").notNull().default(1),
    amount: c.decimal("amount", 2).notNull(),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    index("order_addons_order_idx").on(t.orderId),
  ],
);

export const orderActivitiesDef = defineTable(
  "order_activities",
  {
    ...c.base("oac"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id, { onDelete: "cascade" }),
    type: c.string("type", 64).$type<(typeof orderActivityType.enumValues)[number]>().notNull(),
    note: c.text("note"),
    fromStatus: c.string("from_status", 64).$type<(typeof orderStatus.enumValues)[number]>(),
    toStatus: c.string("to_status", 64).$type<(typeof orderStatus.enumValues)[number]>(),
    deliveryId: c.ref("delivery_id"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
    /** The channel a customer change came through; null = website or staff. */
    source: c.string("source", 16).$type<"whatsapp">(),
  },
  (t) => [
    index("order_activities_type_created_idx").on(t.type, t.createdAt),
    index("order_activities_order_created_idx").on(t.orderId, t.createdAt),
    index("order_activities_organization_idx").on(t.organizationId),
    index("order_activities_delivery_idx").on(t.deliveryId),
    check("order_activities_type_enum", (t) => oneOf(t.type, orderActivityType.enumValues)),
    check("order_activities_fromStatus_enum", (t) => oneOf(t.fromStatus, orderStatus.enumValues)),
    check("order_activities_toStatus_enum", (t) => oneOf(t.toStatus, orderStatus.enumValues)),
  ],
);

export const orderOrdering = { enumValues: ORDERINGS };
export const orderStatus = { enumValues: ["pending", "active", "waitlisted", "cancelled", "paused", "completed"] as const };
export const paymentStatus = { enumValues: [
  "simulated_paid", "pending", "refunded",
  "awaiting_payment", "pending_verification", "paid", "rejected",
] as const };
export const paymentMethod = { enumValues: ["simulated", "cash", "etransfer", "manual", "stripe"] as const };
export const orderActivityType = { enumValues: [
  "created", "status_change", "paused", "resumed", "cancelled", "activated", "meal_pick", "note",
  "skipped", "unskipped", "delivery_address_changed", "pool_scheduled",
  "payment_claimed", "payment_verified", "payment_rejected",
  "route_pushed", "route_completed",
  "category_swap_applied", "category_swap_removed",
  "complimentary_granted",
  "payment_failed", "payment_refunded", "payment_disputed",
] as const };
