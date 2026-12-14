import { index, integer, sqliteTable, text, type AnySQLiteColumn, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { sql } from "drizzle-orm";
import { updatableColumns } from "../columns";

import { addressTags, deliveryStrategies, deliveryStrategyGroups, deliveryZones } from "./delivery";
import { customerAddresses } from "./addresses";
import { orders } from "./orders";
import { holidays } from "./holidays";
import { organization } from "./organizations";

export const deliveryStatus = sqliteEnum("delivery_status", ["scheduled", "paused", "skipped", "cancelled"]);

export const deliveries = sqliteTable("deliveries", {
  ...updatableColumns("dlv"),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  deliveryDate: text("delivery_date").notNull(),
  status: deliveryStatus("status").notNull().default("scheduled"),
  // Snapshot of this row's cutoff instant. Missed-ness must never be re-derived from the
  // mutable app.cutoffHour/timezone, or an admin edit could un-miss a delivery that already
  // spawned a make-up.
  cutoffAt: integer("cutoff_at").notNull(),
  // How many tiffins THIS row is worth — normally order.persons, but a weekend add-on of a
  // Mon-Fri option ships with the preceding Friday, so that Friday's row carries the extra
  // units (see materializeDeliveries). A weekly option (one delivery day, e.g. Sunday) has real
  // weekend drops: its row carries the whole week. Every write path
  // sets this explicitly; the default exists only to keep the column safely NOT NULL.
  // lib/deliveries/tiffin-counts.ts sums this per row rather than assuming a flat persons
  // multiplier — that's what makes a bundled Friday count (and pool, on a miss) correctly.
  tiffinUnits: integer("tiffin_units").notNull().default(1),
  // ISO dates (YYYY-MM-DD, sorted) of the eating days this trip carries, INCLUDING its own
  // date. NULL = legacy row, covers only delivery_date. Invariant: tiffin_units = length * persons.
  coversDates: text("covers_dates", { mode: "json" }).$type<string[]>(),
  // Set on a source row whose whole trip was merged into another scheduled trip (reschedule
  // onto an occupied date, or re-delivery). Its tiffins live on the target now, so the row is
  // settled: never pooled, not debt, not a hold day.
  mergedIntoDeliveryId: text("merged_into_delivery_id")
    .references((): AnySQLiteColumn => deliveries.id),
  // A missed original spawns at most one make-up, ever. NULLs are distinct in Postgres, so the
  // N originals coexist under this unique index.
  makeupForDeliveryId: text("makeup_for_delivery_id")
    .references((): AnySQLiteColumn => deliveries.id),
  // Set once when this miss's tiffins were added to orders.pooled_tiffin_count (idempotent
  // reconcile). NULL = not yet accounted into the pool.
  pooledAt: integer("pooled_at"),
  // Set on a free tiffin staff gave (missed deliveries, goodwill): the reason, shown to the
  // customer. NULL = a paid tiffin.
  complimentaryNote: text("complimentary_note"),
  // Optional: the missed delivery this free tiffin makes up for. One free tiffin per miss.
  complimentaryForDeliveryId: text("complimentary_for_delivery_id")
    .references((): AnySQLiteColumn => deliveries.id, { onDelete: "set null" }),
  // addressLine NULL = inherit the order's address (and its unit/instructions/strategy).
  addressId: text("address_id").references(() => customerAddresses.id, { onDelete: "set null" }),
  fullName: text("full_name"),
  addressLine: text("address_line"),
  addressUnit: text("address_unit"),
  city: text("city"),
  postalCode: text("postal_code"),
  deliveryInstructions: text("delivery_instructions"),
  deliveryStrategyId: text("delivery_strategy_id").references(() => deliveryStrategies.id),
  // Picked strategy options, at most one per strategy group. No FK on arrays; options are
  // soft-deleted, so ids stay resolvable. Supersedes delivery_strategy_id.
  deliveryStrategyIds: text("delivery_strategy_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'{}'::bigint[]`),
  // This delivery's own tag when re-addressed; null = no drop-off at that address.
  deliveryTagId: text("delivery_tag_id").references(() => deliveryStrategyGroups.id),
  addressTagId: text("address_tag_id").references(() => addressTags.id),
  zoneId: text("zone_id").references(() => deliveryZones.id),
  // Route assignment, WRITTEN ONLY BY THE OPTIMOROUTE PULL — never by hand and never by
  // the app's own logic. OptimoRoute plans the routes; these columns are a cache of its
  // answer so labels can print in the order the van is loaded. A stale value is corrected
  // by pulling again, and cleared when a delivery drops off the plan.
  routeDriverSerial: text("route_driver_serial"),
  routeDriverName: text("route_driver_name"),
  routeStopNumber: integer("route_stop_number"),
  routeSyncedAt: integer("route_synced_at"),
  // Proof-of-delivery confirmation, WRITTEN ONLY BY THE OPTIMOROUTE COMPLETION PULL.
  // Deliberately additive: today's cutoff-passed-and-still-scheduled assumption (see
  // lib/deliveries/tiffin-counts.ts) keeps deciding "delivered" for billing. A "success"
  // completion just records real-world confirmation alongside that assumption. A "failed"
  // completion is the one case that acts — see completions.ts, which flips the row to
  // skipped (reusing skipDelivery/reconcilePoolFromMisses) exactly as a manual skip would.
  optimoCompletionStatus: text("optimo_completion_status"), // "success" | "failed"
  optimoCompletedAt: integer("optimo_completed_at"),
  // Driver's failure note (OptimoRoute's `form.note`) — null on a success completion.
  optimoCompletionNote: text("optimo_completion_note"),
  // Set on the row a holiday closed (the row stays on the closed date). It tells "we were
  // closed" from a customer pause or a hold: every pause rule skips it (CUSTOMER_PAUSED in
  // lib/deliveries/pause-state.ts). Status is `paused` for a declared holiday; a hold tagged
  // after the fact keeps `skipped`.
  holidayId: text("holiday_id").references(() => holidays.id),
  // Set on an ordinary delivery a holiday added at plan end: the closed row it stands in for.
  // Not a make-up (the customer can move, pause or hold it). A closed trip that carried
  // several eating days has several rows pointing at it, so this is not unique.
  holidayExtraForDeliveryId: text("holiday_extra_for_delivery_id")
    .references((): AnySQLiteColumn => deliveries.id),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  uniqueIndex("deliveries_order_date_unique").on(t.orderId, t.deliveryDate),
  uniqueIndex("deliveries_makeup_unique").on(t.makeupForDeliveryId),
  uniqueIndex("deliveries_complimentary_for_unique").on(t.complimentaryForDeliveryId),
  // Kitchen/dispatch/cutoff scans are date-range queries; the order-leading uniques cannot serve them.
  index("deliveries_date_idx").on(t.deliveryDate),
  index("deliveries_zone_idx").on(t.zoneId),
  index("deliveries_address_idx").on(t.addressId),
  index("deliveries_delivery_strategy_idx").on(t.deliveryStrategyId),
  index("deliveries_address_tag_idx").on(t.addressTagId),
  index("deliveries_delivery_tag_idx").on(t.deliveryTagId),
  index("deliveries_merged_into_idx").on(t.mergedIntoDeliveryId).where(sql`${t.mergedIntoDeliveryId} is not null`),
  index("deliveries_organization_idx").on(t.organizationId),
  index("deliveries_holiday_idx").on(t.holidayId).where(sql`${t.holidayId} is not null`),
  index("deliveries_holiday_extra_for_idx").on(t.holidayExtraForDeliveryId).where(sql`${t.holidayExtraForDeliveryId} is not null`),
]);
