import { orgScope, type Visible, noVisibleOrgs } from "@/lib/tenant/org-scope";
import "server-only";
import { and, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";
import { deliveryZones, mealSizes, orders, payments, plans } from "@/db/schema";
import { PAID } from "@/lib/payments/status";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { isoDateInZone } from "@foundry/commons/util/dates";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import {
  buildAnalyticsScope,
  DATE_BASIS_LABEL,
  intersectOrgs,
  NoClientAccessError,
  noOrgs,
  type ScopeSearchParams,
} from "./scope.pure";

export {
  buildAnalyticsScope,
  DATE_BASIS_LABEL,
  intersectOrgs,
  NoClientAccessError,
  noOrgs,
  type ScopeSearchParams,
};

/** Throws instead of returning an empty scope, so a zeroed dashboard is never mistaken for real data. */
export async function resolveAnalyticsScope(
  sp: ScopeSearchParams,
  session: Parameters<typeof resolveSessionVisibleOrgIds>[0],
): Promise<AnalyticsScope> {
  const [{ timezone }, visible] = await Promise.all([getAppSettings(), resolveSessionVisibleOrgIds(session)]);
  if (noVisibleOrgs(visible)) throw new NoClientAccessError("no_visible_orgs");
  const scope = buildAnalyticsScope(sp, visible, timezone);
  if (Array.isArray(scope.orgIds) && scope.orgIds.length === 0) throw new NoClientAccessError("org_not_visible");
  return scope;
}

type Facets = Pick<AnalyticsScope, "plans" | "mealSizes" | "zones">;

export function facetsWhere(f: Facets): SQL | undefined {
  const parts: SQL[] = [];
  if (f.plans.length) {
    parts.push(sql`${orders.planId} in (select ${plans.id} from ${plans} where ${inArray(plans.key, f.plans)})`);
  }
  if (f.mealSizes.length) {
    parts.push(
      sql`${orders.mealSizeId} in (select ${mealSizes.id} from ${mealSizes} where ${inArray(mealSizes.key, f.mealSizes)})`,
    );
  }
  if (f.zones.length) {
    parts.push(
      sql`${orders.zoneId} in (select ${deliveryZones.id} from ${deliveryZones} where ${inArray(deliveryZones.name, f.zones)})`,
    );
  }
  return parts.length ? and(...parts) : undefined;
}

export const intCount = sql<number>`cast(count(*) as int)`;

/** Orders minus cancelled ones nobody paid for: those never ran. */
export const ranOrders = sql`not (${orders.status} = 'cancelled' and not exists (
  select 1 from ${payments} where ${payments.orderId} = ${orders.id} and ${inArray(payments.status, [...PAID])}
))`;

/** Org (via the order's own organization_id) plus plan / meal size / zone. `[]` orgs matches nothing. */
export function ordersScope(scope: Pick<AnalyticsScope, "orgIds"> & Facets): SQL | undefined {
  return and(orgScope(orders.organizationId, scope.orgIds), facetsWhere(scope));
}

type Window = { fromMs?: number; toMs?: number };

export function dateWhere(col: AnyColumn | SQL, w: Window): SQL | undefined {
  const parts: SQL[] = [];
  if (w.fromMs != null) parts.push(sql`${col} >= ${w.fromMs}`);
  if (w.toMs != null) parts.push(sql`${col} <= ${w.toMs}`);
  return parts.length ? and(...parts) : undefined;
}

/** ISO `date` columns (delivery_date): the range is converted through the business timezone. */
export function dateWhereCalendar(col: AnyColumn, w: Window & { tz: string }): SQL | undefined {
  const parts: SQL[] = [];
  if (w.fromMs != null) parts.push(gte(col, isoDateInZone(w.fromMs, w.tz)));
  if (w.toMs != null) parts.push(lte(col, isoDateInZone(w.toMs, w.tz)));
  return parts.length ? and(...parts) : undefined;
}

/** Local calendar day of an epoch-ms column; tz is a bound value, never interpolated. */
export function localDay(col: AnyColumn | SQL, tz: string): SQL {
  return sql`(to_timestamp(${col} / 1000.0) at time zone ${tz})::date`;
}

