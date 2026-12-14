import { check, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { baseColumns, updatableColumns } from "../columns";
import { sql } from "drizzle-orm";

import { deliveryFrequencies, mealSizes, plans } from "./catalog";
import { deliveryZones } from "./delivery";
import { deliveryStrategies, deliveryStrategyGroups, addressTags } from "./delivery";
import { customerAddresses } from "./addresses";
import { users } from "./auth";
import { organization } from "./organizations";
import { ORDERINGS } from "./enums";

// How an order is counted: eating days (tiffins) or a quantity of meals per delivery.
export const orderOrdering = sqliteEnum("order_ordering", ORDERINGS);
export const orderStatus = sqliteEnum("order_status", ["pending", "active", "waitlisted", "cancelled", "paused", "completed"]);
export const paymentStatus = sqliteEnum("payment_status", [
  "simulated_paid", "pending", "refunded",
  "awaiting_payment", "pending_verification", "paid", "rejected",
]);
export const paymentMethod = sqliteEnum("payment_method", ["simulated", "cash", "etransfer", "manual", "stripe"]);
// Append-only in practice: Postgres cannot drop an enum value, and the log table holds
// history keyed on these. New values go on the end.
export const orderActivityType = sqliteEnum("order_activity_type", [
  "created", "status_change", "paused", "resumed", "cancelled", "activated", "meal_pick", "note",
  "skipped", "unskipped", "delivery_address_changed", "pool_scheduled",
  "payment_claimed", "payment_verified", "payment_rejected",
  "route_pushed", "route_completed",
  "category_swap_applied", "category_swap_removed",
  "complimentary_granted",
  "payment_failed", "payment_refunded", "payment_disputed",
]);

/** A dish chosen at checkout for the delivery at `delivery` (an index in date order); `dishId` is a dish public id. */
export type DraftDishPick = { delivery: number; dishId: string; quantity: number };

export const orders = sqliteTable("orders", {
  ...updatableColumns("ord"),
  userId: text("user_id").references(() => users.id),
  currentOwner: text("current_owner").references(() => users.id),
  planId: text("plan_id").notNull().references(() => plans.id),
  mealSizeId: text("meal_size_id").notNull().references(() => mealSizes.id),
  frequencyId: text("frequency_id").notNull().references(() => deliveryFrequencies.id),
  persons: integer("persons").notNull().default(1),
  mealSlots: text("meal_slots", { mode: "json" }).$type<string[]>().notNull().default(["lunch"]),
  // Snapshot of per-category counts from the chosen meal size at checkout (immutable).
  categoryCounts: text("category_counts", { mode: "json" }).$type<Record<string, number>>().notNull().default({}),
  // Weekdays the customer eats ("mon".."sun", may include sat/sun). Null on orders
  // created before delivery days and eating days were split — those still derive
  // their days from the frequency row + include_saturday/include_sunday.
  eatingDays: text("eating_days", { mode: "json" }).$type<string[]>(),
  includeSaturday: integer("include_saturday", { mode: "boolean" }).notNull().default(false),
  includeSunday: integer("include_sunday", { mode: "boolean" }).notNull().default(false),
  durationWeeks: integer("duration_weeks").notNull(),
  // Set together when the order is a trial. trialLength is the count the customer
  // chose (1 through the max at checkout). trialWeekdays is the send-day list
  // copied then, so a later settings edit does not move an order already placed.
  // Null trialLength means a normal weekly subscription.
  trialLength: integer("trial_length"),
  trialWeekdays: text("trial_weekdays", { mode: "json" }).$type<string[]>(),
  startDate: text("start_date").notNull(),
  tiffinCount: integer("tiffin_count").notNull(),
  // Tiffins owed but not yet placed on a calendar date (post-cutoff skip/pause misses).
  // Customer schedules these after the last delivery via scheduleFromPool.
  pooledTiffinCount: integer("pooled_tiffin_count").notNull().default(0),
  // Free tiffins staff gave on top of tiffin_count (one complimentary delivery row each, times
  // persons). Kept apart from tiffin_count so pricing and Bills never see them as paid.
  complimentaryTiffins: integer("complimentary_tiffins").notNull().default(0),
  // Customer switch in the pause drawer: a paused day past its cutoff moves to the first free
  // plan weekday after the last delivery (lib/deliveries/pause-auto-move.ts). Off: it waits as a hold.
  autoMovePaused: integer("auto_move_paused", { mode: "boolean" }).notNull().default(false),
  perTiffinPrice: text("per_tiffin_price").notNull(),
  pricingSnapshot: text("pricing_snapshot", { mode: "json" }).notNull(),
  total: text("total").notNull(),
  status: orderStatus("status").notNull().default("pending"),
  ordering: orderOrdering("ordering").notNull().default("days"),
  // Quantity orders: meals per delivery, one entry per delivery weekday, Monday first (a trial holds one).
  unitsPerDelivery: text("units_per_delivery", { mode: "json" }).$type<number[]>(),
  // Dish choices made at checkout, kept only until deliveries exist. `delivery` is the 0-based index into the planned delivery dates.
  draftDishPicks: text("draft_dish_picks", { mode: "json" }).$type<DraftDishPick[]>(),
  deploymentId: text("deployment_id").notNull().unique(),
  zoneId: text("zone_id").references(() => deliveryZones.id),
  // The plan's main saved address. The snapshot columns below stay the source of truth for
  // what was delivered; this link lets an edit/delete of the saved address follow the plan.
  addressId: text("address_id").references(() => customerAddresses.id, { onDelete: "set null" }),
  fullName: text("full_name").notNull(),
  addressLine: text("address_line").notNull(),
  // The unit is its own customer-typed field, never parsed out of addressLine: Google's formatted address has
  // no reliable subpremise.
  addressUnit: text("address_unit"),
  deliveryInstructions: text("delivery_instructions"),
  deliveryCharge: text("delivery_charge").notNull().default("0.00"),
  deliveryStrategyId: text("delivery_strategy_id").references(() => deliveryStrategies.id),
  // Picked strategy options, at most one per strategy group. No FK on arrays; options are
  // soft-deleted, so ids stay resolvable. Supersedes delivery_strategy_id.
  deliveryStrategyIds: text("delivery_strategy_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'{}'::bigint[]`),
  // The tag (Home, Apartment…) picked with the plan's address, optional.
  deliveryTagId: text("delivery_tag_id").references(() => deliveryStrategyGroups.id),
  addressTagId: text("address_tag_id").references(() => addressTags.id),
  city: text("city").notNull(),
  postalCode: text("postal_code").notNull(),
  // Resolved via @foundry/places resolveAndPersist (AWS only). Nullable: an order must save when resolution fails.
  latitude: real("latitude"),
  longitude: real("longitude"),
  // Which client the order belongs to. Stamped server-side from the checkout context, never from client
  // input (money-path rule).
  organizationId: text("organization_id").references(() => organization.id),
  // "Look out for": any staff member flags an order the whole team should watch, with why.
  // Null lookOutAt means not flagged; by/note are cleared with it.
  lookOutAt: integer("look_out_at"),
  lookOutBy: text("look_out_by").references(() => users.id),
  lookOutNote: text("look_out_note"),
  // Meta CAPI: browser/request context captured on the customer's checkout request
  // (IP, UA, _fbp/_fbc, event_source_url). Read for order_submitted (claim) and
  // Purchase (settle) — never from webhook/staff headers. Null on staff-created
  // or pre-Meta orders.
  metaAttribution: text("meta_attribution", { mode: "json" }).$type<{
    clientIpAddress?: string;
    clientUserAgent?: string;
    fbp?: string;
    fbc?: string;
    eventSourceUrl?: string;
    /** First-party id shared with Pixel init, so Purchase can dedupe after the browser is gone. */
    externalId?: string;
    /** Last-touch ad tags (tg_utm cookie), only for buyers who accepted analytics. */
    utm?: { source?: string; medium?: string; campaign?: string; content?: string; term?: string };
  } | null>(),
  // False for renewals — Purchase CAPI fires only for first-time plan purchases.
  metaPurchaseEligible: integer("meta_purchase_eligible", { mode: "boolean" }).notNull().default(true),
}, (t) => [
  check("orders_quantity_has_split", sql`${t.ordering} <> 'quantity' OR coalesce(cardinality(${t.unitsPerDelivery}), 0) > 0`),
  // The Orders "Look out for" tab: only flagged rows, newest flag first.
  index("orders_look_out_idx").on(t.lookOutAt).where(sql`${t.lookOutAt} is not null`),
  // Customer 360 + lists filter user_id and sort created_at desc.
  index("orders_user_created_idx").on(t.userId, t.createdAt),
  // Reassignment: staff "my queue" views filter by current_owner.
  index("orders_current_owner_idx").on(t.currentOwner),
  index("orders_organization_idx").on(t.organizationId),
  // Admin Orders list: default sort createdAt desc, status-pill filter.
  index("orders_status_created_idx").on(t.status, t.createdAt),
  // FK columns: plan/zone filters on the admin list and kitchen roll-ups.
  index("orders_plan_idx").on(t.planId),
  index("orders_zone_idx").on(t.zoneId),
  index("orders_meal_size_idx").on(t.mealSizeId),
  index("orders_frequency_idx").on(t.frequencyId),
  index("orders_delivery_strategy_idx").on(t.deliveryStrategyId),
  index("orders_address_tag_idx").on(t.addressTagId),
  index("orders_delivery_tag_idx").on(t.deliveryTagId),
  index("orders_address_idx").on(t.addressId),
]);

// A customer-submitted proof image for a manual payment claim (same shape as ticket
// attachments): path = secured original, thumbPath = secured blurred+watermarked thumbnail; thumbUrl = legacy public thumbnail (old rows).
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

export const payments = sqliteTable("payments", {
  ...baseColumns("pay"),
  orderId: text("order_id").notNull().references(() => orders.id),
  status: paymentStatus("status").notNull().default("simulated_paid"),
  method: paymentMethod("method").notNull().default("simulated"),
  amount: text("amount").notNull(),
  capturedAt: integer("captured_at"),
  // Manual-claim fields: customer-entered transfer reference and/or an uploaded proof image,
  // stamped when the claim is submitted (status → pending_verification).
  reference: text("reference"),
  proof: text("proof", { mode: "json" }).$type<PaymentProof>(),
  claimedAt: integer("claimed_at"),
  note: text("note"),
  // Stripe: the PaymentIntent currently backing this payment, and the event that settled it.
  providerRef: text("provider_ref"),
  providerEventId: text("provider_event_id"),
  // Throttle for the lazy on-view status check (no cron).
  providerCheckedAt: integer("provider_checked_at"),
  cardBrand: text("card_brand"),
  cardLast4: text("card_last4"),
  // Credit-card surcharge charged on top of `amount`; the ledger credit is amount + surcharge.
  surchargeAmount: text("surcharge_amount").notNull().default("0"),
  taxCalculationId: text("tax_calculation_id"),
  taxSource: text("tax_source"), // 'stripe' | 'fallback' | null
  // Count of definitively failed saved-card charges; part of the Stripe idempotency key (same value = same charge).
  chargeAttempt: integer("charge_attempt").notNull().default(0),
  // When an unpaid Stripe payment link stops working (ms).
  expiresAt: integer("expires_at"),
  // Priced add-on request, applied once Stripe confirms payment.
  addonRequest: text("addon_request", { mode: "json" }).$type<AddonRequest>(),
  organizationId: text("organization_id").references(() => organization.id),
  // Meta CAPI Purchase: claimed before the network call so webhook retries cannot double-send.
  metaPurchaseSentAt: integer("meta_purchase_sent_at"),
}, (t) => [
  index("payments_provider_ref_idx").on(t.providerRef),
  uniqueIndex("payments_provider_event_idx").on(t.providerEventId),
  index("payments_order_idx").on(t.orderId),
  index("payments_organization_idx").on(t.organizationId),
  // section-seen.service.ts filters status='pending_verification' alone.
  index("payments_status_idx").on(t.status),
]);

// One row per add-on picked on an order, priced at order time — the structured
// counterpart to the "Extra Roti (add-on, 4 wk)" line already folded into
// orders.pricingSnapshot.lineItems. That snapshot is the immutable billing
// receipt; this table is what lets ops query "which orders picked add-on X"
// or total an add-on's uptake without parsing line-item label strings.
export const orderAddons = sqliteTable("order_addons", {
  ...baseColumns("oad"),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  // Denormalized key/name/rate, not a live FK to addons — an order must keep
  // showing what was actually sold even if the addon is later renamed/retired.
  addonKey: text("addon_key").notNull(),
  addonName: text("addon_name").notNull(),
  // Dish-category key and per-row TU at order time: each qty adds one such row to every
  // tiffin (picks, kitchen, labels), never to swaps.
  category: text("category").notNull(),
  // addons.plan_id at order time: the menu this row's picks come from.
  planId: text("plan_id").notNull().references(() => plans.id),
  // addons.fallback_plan_ids at order time: plans tried, in order, when the day has no plan_id dish.
  fallbackPlanIds: text("fallback_plan_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'{}'::bigint[]`),
  tuAmount: text("tu_amount").notNull(),
  pricePerTiffin: text("price_per_tiffin").notNull(),
  qty: integer("qty").notNull().default(1),
  amount: text("amount").notNull(),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("order_addons_order_idx").on(t.orderId),
]);

export const orderActivities = sqliteTable("order_activities", {
  ...baseColumns("oac"),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  type: orderActivityType("type").notNull(),
  note: text("note"),
  fromStatus: orderStatus("from_status"),
  toStatus: orderStatus("to_status"),
  // Plain bigint, no .references(): a TS-level reference would cycle orders -> deliveries -> orders.
  // FK (ON DELETE SET NULL) added in raw SQL in migration 0009.
  deliveryId: text("delivery_id"),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("order_activities_order_created_idx").on(t.orderId, t.createdAt),
  index("order_activities_organization_idx").on(t.organizationId),
  index("order_activities_delivery_idx").on(t.deliveryId),
]);
