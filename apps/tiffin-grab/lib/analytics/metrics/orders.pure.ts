import { and, between, inList, type Condition } from "@foundry/commons/model/condition";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";

// ORDER_FACET_FIELDS is type-imported by orders-spec.ts, so keep it a plain const. Shared by the Orders page and analytics drill links.
export const ORDER_FACET_FIELDS = ["status", "plan", "tier", "mealSize", "zone", "org", "createdAt"] as const;
export type OrderFacetField = (typeof ORDER_FACET_FIELDS)[number];

export type OrderCountExtra = { status?: string[] };

/** The Condition the Orders listing parses from the same URL. Org narrowing is the listing's `visible` argument (scope.orgIds). */
export function scopeToOrdersCondition(scope: AnalyticsScope, extra: OrderCountExtra = {}): Condition {
  const parts: Condition[] = [between("createdAt", scope.fromMs, scope.toMs)];
  if (extra.status?.length) parts.push(inList("status", extra.status));
  if (scope.plans.length) parts.push(inList("plan", scope.plans));
  if (scope.mealSizes.length) parts.push(inList("mealSize", scope.mealSizes));
  if (scope.zones.length) parts.push(inList("zone", scope.zones));
  return and(...parts);
}
