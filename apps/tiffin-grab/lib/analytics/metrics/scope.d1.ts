import { and, gte, inArray, lte, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { isoDateInZone } from "@foundry/commons/util/dates";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { PAID } from "@/lib/payments/status";
import type { AppSettingsD1 } from "@/lib/settings/settings.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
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
export function resolveAnalyticsScope(
  sp: ScopeSearchParams,
  visible: Visible,
  settings: Pick<AppSettingsD1, "timezone">,
  now = Date.now(),
): AnalyticsScope {
  if (noVisibleOrgs(visible)) throw new NoClientAccessError("no_visible_orgs");
  const scope = buildAnalyticsScope(sp, visible, settings.timezone, now);
  if (Array.isArray(scope.orgIds) && scope.orgIds.length === 0) throw new NoClientAccessError("org_not_visible");
  return scope;
}

const inStrings = (col: AnyColumn, vals: readonly string[]): SQL =>
  vals.length === 0
    ? sql`1 = 0`
    : vals.length <= 90
      ? inArray(col, [...vals])
      : sql`${col} in (select value from json_each(${JSON.stringify(vals)}))`;

type Facets = Pick<AnalyticsScope, "plans" | "mealSizes" | "zones">;

export function facetsWhere(f: Facets): SQL | undefined {
  const parts: SQL[] = [];
  if (f.plans.length) {
    parts.push(sql`${s.orders.planId} in (select ${s.plans.id} from ${s.plans} where ${inStrings(s.plans.key, f.plans)})`);
  }
  if (f.mealSizes.length) {
    parts.push(
      sql`${s.orders.mealSizeId} in (select ${s.mealSizes.id} from ${s.mealSizes} where ${inStrings(s.mealSizes.key, f.mealSizes)})`,
    );
  }
  if (f.zones.length) {
    parts.push(
      sql`${s.orders.zoneId} in (select ${s.deliveryZones.id} from ${s.deliveryZones} where ${inStrings(s.deliveryZones.name, f.zones)})`,
    );
  }
  return parts.length ? and(...parts) : undefined;
}

export const intCount = sql<number>`cast(count(*) as integer)`;

const paidSql = sql.join(PAID.map((st) => sql`${st}`), sql`, `);

/** Orders minus cancelled ones nobody paid for: those never ran. Explicit table names avoid SQLite single-table column stripping. */
export const ranOrders = sql`not (orders.status = 'cancelled' and not exists (
  select 1 from ${s.payments} p where p.order_id = orders.id and p.status in (${paidSql})
))`;

/** Org (via the order's own organization_id) plus plan / meal size / zone. `[]` orgs matches nothing. */
export function ordersScope(scope: Pick<AnalyticsScope, "orgIds"> & Facets): SQL | undefined {
  return and(orgScope(s.orders.organizationId, scope.orgIds), facetsWhere(scope));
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
