import { and, eq, gte, lte, sql } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { CAPTURED } from "@/lib/payments/status";
import { ordersScope } from "./metrics/scope.d1";

const capturedSql = sql.join(CAPTURED.map((st) => sql`${st}`), sql`, `);
const wpMigratedSql = sql`(json_type(${s.orders.pricingSnapshot}, '$.wordpress') is not null and not exists (
  select 1 from ${s.payments} wp_p where wp_p.order_id = ${s.orders.id}
  and wp_p.status in (${capturedSql}) and wp_p.addon_request is null
))`;

export function deliveredBase(scope: AnalyticsScope, from: string, to: string) {
  return [
    eq(s.deliveries.status, "scheduled"),
    eq(s.deliveries.optimoCompletionStatus, "success"),
    gte(s.deliveries.deliveryDate, from),
    lte(s.deliveries.deliveryDate, to),
    ordersScope(scope),
  ];
}

/** Delivered tiffins in a date window, WordPress-migrated orders excluded. Shared by earned revenue and food cost. */
export function deliveredWhere(scope: AnalyticsScope, from: string, to: string) {
  return and(...deliveredBase(scope, from, to), sql`not ${wpMigratedSql}`);
}
