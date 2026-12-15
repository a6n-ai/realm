import { and, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { dateWhere } from "./metrics/scope.d1";

const inStrings = (col: AnyColumn, vals: readonly string[]): SQL =>
  vals.length === 0
    ? sql`1 = 0`
    : vals.length <= 90
      ? inArray(col, [...vals])
      : sql`${col} in (select value from json_each(${JSON.stringify(vals)}))`;

type Facets = Pick<AnalyticsScope, "plans" | "mealSizes" | "zones">;

export function inquiryFacetsWhere(f: Facets): SQL | undefined {
  const parts: SQL[] = [];
  if (f.plans.length) parts.push(inStrings(s.inquiries.planInterest, f.plans));
  // Interest stores meal size publicId (which is id on D1); shared filters use meal size keys.
  if (f.mealSizes.length) {
    parts.push(
      sql`${s.inquiries.mealSizeInterest} in (select ${s.mealSizes.id} from ${s.mealSizes} where ${inStrings(s.mealSizes.key, f.mealSizes)})`,
    );
  }
  if (f.zones.length) {
    parts.push(
      sql`${s.inquiries.zoneId} in (select ${s.deliveryZones.id} from ${s.deliveryZones} where ${inStrings(s.deliveryZones.name, f.zones)})`,
    );
  }
  return parts.length ? and(...parts) : undefined;
}

// Client: the activity's own organization_id, else its inquiry's (activities do not get one on insert).
function activityOrgWhere(orgIds: AnalyticsScope["orgIds"]): SQL | undefined {
  if (orgIds === "all") return undefined;
  if (orgIds.length === 0) return sql`1 = 0`;
  return sql`coalesce(${s.inquiryActivities.organizationId}, ${s.inquiries.organizationId}) in (select value from json_each(${JSON.stringify(orgIds)}))`;
}

/** Activities in range (their own created_at) for the client and the inquiry's facets. Needs `inquiries` joined. */
export function activityScopeWhere(scope: AnalyticsScope): SQL | undefined {
  const parts = [dateWhere(s.inquiryActivities.createdAt, scope), activityOrgWhere(scope.orgIds), inquiryFacetsWhere(scope)];
  const defined = parts.filter((p): p is SQL => p != null);
  return defined.length ? and(...defined) : undefined;
}

/**
 * A lead is a `created` activity with origin lead (no origin means lead), or a reopened reinquiry.
 * SQLite json_extract returns 1 for JSON boolean `true`.
 */
export const newLeadsSql = sql`((${s.inquiryActivities.type} = 'created' and coalesce(json_extract(${s.inquiryActivities.details}, '$.origin'), 'lead') = 'lead')
  or (${s.inquiryActivities.type} = 'reinquiry' and json_extract(${s.inquiryActivities.details}, '$.reopened') in (1, 'true')))`;

function inquiryOriginIn(origins: string[]): SQL {
  return sql`exists (
    select 1 from ${s.inquiryActivities} c
    where c.inquiry_id = ${s.inquiryActivities.inquiryId} and c.type = 'created'
      and coalesce(json_extract(c.details, '$.origin'), 'lead') in (${sql.join(origins.map((o) => sql`${o}`), sql`, `)})
  )`;
}

export function firstSaleSql(kind: "lead" | "direct"): SQL {
  const origins = kind === "lead" ? ["lead"] : ["purchase", "backfill"];
  return sql`(${s.inquiryActivities.type} = 'converted' and ${inquiryOriginIn(origins)})`;
}

export const renewalsDueSql = sql`${s.inquiryActivities.type} = 'renewal_started'`;
export const renewedSql = sql`${s.inquiryActivities.type} = 'renewed'`;

export function lostSql(kind: "lead" | "renewal"): SQL {
  return kind === "lead"
    ? sql`(${s.inquiryActivities.type} = 'stage_change' and ${s.inquiryActivities.toStage} = 'lost')`
    : sql`(${s.inquiryActivities.type} = 'stage_change' and json_extract(${s.inquiryActivities.details}, '$.renewalStatusTo') = 'not_renewed')`;
}

// Placement among the customer's orders, cancelled included (same rule as inquiries.service listActivities).
// Needs `orders` joined on the activity's order_id.
export const orderRankSql = sql<number>`(select cast(count(*) as integer) from ${s.orders} o2 where o2.user_id = ${s.orders.userId} and o2.created_at <= ${s.orders.createdAt})`;

/**
 * Renewal number of a renewal event: renewal_started is stamped on the order that is ending (rank N -> renewal N),
 * renewed on the new order (rank N -> renewal N-1), so both land on the same renewal. 4 buckets every later one.
 */
export const renewalNumberSql = sql<number>`min(case when ${s.inquiryActivities.type} = 'renewed' then ${orderRankSql} - 1 else ${orderRankSql} end, 4)`;
