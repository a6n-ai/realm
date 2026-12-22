import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { ordersDef } from "./orders";
import { customerAddressesDef, deliveryStrategiesDef, deliveryStrategyGroupsDef, addressTagsDef, deliveryZonesDef } from "./shared";
import { holidaysDef } from "./holidays";
import { organizationDef } from "./organizations";



export const deliveriesDef = defineTable(
  "deliveries",
  {
    ...c.updatable("dlv"),
    publicId: c.alias("public_id", "id"),
    orderId: c.ref("order_id").notNull().references(() => ordersDef.columns.id, { onDelete: "cascade" }),
    deliveryDate: c.string("delivery_date", 10).notNull(),
    status: c.string("status", 64).$type<(typeof deliveryStatus.enumValues)[number]>().notNull().default("scheduled"),
    cutoffAt: c.time("cutoff_at").notNull(),
    tiffinUnits: c.int("tiffin_units").notNull().default(1),
    coversDates: c.json<string[]>("covers_dates"),
    mergedIntoDeliveryId: c.ref("merged_into_delivery_id"),
    makeupForDeliveryId: c.ref("makeup_for_delivery_id"),
    pooledAt: c.time("pooled_at"),
    complimentaryNote: c.text("complimentary_note"),
    complimentaryForDeliveryId: c.ref("complimentary_for_delivery_id"),
    addressId: c.ref("address_id").references(() => customerAddressesDef.columns.id, { onDelete: "set null" }),
    fullName: c.text("full_name"),
    addressLine: c.text("address_line"),
    addressUnit: c.text("address_unit"),
    city: c.text("city"),
    postalCode: c.text("postal_code"),
    deliveryInstructions: c.text("delivery_instructions"),
    deliveryStrategyId: c.ref("delivery_strategy_id").references(() => deliveryStrategiesDef.columns.id),
    deliveryStrategyIds: c.json<string[]>("delivery_strategy_ids").notNull().default([]),
    deliveryTagId: c.ref("delivery_tag_id").references(() => deliveryStrategyGroupsDef.columns.id),
    addressTagId: c.ref("address_tag_id").references(() => addressTagsDef.columns.id),
    zoneId: c.ref("zone_id").references(() => deliveryZonesDef.columns.id),
    routeDriverSerial: c.text("route_driver_serial"),
    routeDriverName: c.text("route_driver_name"),
    routeStopNumber: c.int("route_stop_number"),
    routeSyncedAt: c.time("route_synced_at"),
    // The day this delivery's stop is sent for when it goes out with an earlier day's route. NULL: its own delivery_date.
    routeDate: c.string("route_date", 10),
    optimoCompletionStatus: c.text("optimo_completion_status"),
    // "success" | "failed"
  optimoCompletedAt: c.time("optimo_completed_at"),
    optimoCompletionNote: c.text("optimo_completion_note"),
    holidayId: c.ref("holiday_id").references(() => holidaysDef.columns.id),
    holidayExtraForDeliveryId: c.ref("holiday_extra_for_delivery_id"),
    organizationId: c.string("organization_id", 255).references(() => organizationDef.columns.id),
  },
  (t) => [
    index("deliveries_order_status_date_idx").on(t.orderId, t.status, t.deliveryDate),
    index("deliveries_public_id_idx").on(t.publicId),
    index("deliveries_status_date_idx").on(t.status, t.deliveryDate),
    unique("deliveries_order_date_unique").on(t.orderId, t.deliveryDate),
    unique("deliveries_makeup_unique").on(t.makeupForDeliveryId),
    unique("deliveries_complimentary_for_unique").on(t.complimentaryForDeliveryId),
    index("deliveries_date_idx").on(t.deliveryDate),
    index("deliveries_zone_idx").on(t.zoneId),
    index("deliveries_address_idx").on(t.addressId),
    index("deliveries_delivery_strategy_idx").on(t.deliveryStrategyId),
    index("deliveries_address_tag_idx").on(t.addressTagId),
    index("deliveries_delivery_tag_idx").on(t.deliveryTagId),
    index("deliveries_merged_into_idx").on(t.mergedIntoDeliveryId).where((t) => sql`${t.mergedIntoDeliveryId} is not null`),
    index("deliveries_organization_idx").on(t.organizationId),
    index("deliveries_route_date_idx").on(t.routeDate).where((t) => sql`${t.routeDate} is not null`),
    index("deliveries_holiday_idx").on(t.holidayId).where((t) => sql`${t.holidayId} is not null`),
    index("deliveries_holiday_extra_for_idx").on(t.holidayExtraForDeliveryId).where((t) => sql`${t.holidayExtraForDeliveryId} is not null`),
    check("deliveries_status_enum", (t) => oneOf(t.status, deliveryStatus.enumValues)),
  ],
);

export const deliveryStatus = { enumValues: ["scheduled", "paused", "skipped", "cancelled"] as const };
