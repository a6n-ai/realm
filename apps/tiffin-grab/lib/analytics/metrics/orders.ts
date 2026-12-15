import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { orders } from "@/db/schema";
import { ordersListWhere } from "@/lib/orders/queries";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { noOrgs } from "./scope";
import {
  ORDER_FACET_FIELDS,
  scopeToOrdersCondition,
  type OrderCountExtra,
  type OrderFacetField,
} from "./orders.pure";

export { ORDER_FACET_FIELDS, scopeToOrdersCondition, type OrderFacetField };

type Extra = OrderCountExtra;

/** Same where as listOrdersPage, so this equals the listing's total. */
export async function countOrders(scope: AnalyticsScope, extra: Extra = {}): Promise<number> {
  if (noOrgs(scope)) return 0;
  const [{ n }] = await db
    .select({ n: sql<number>`cast(count(*) as int)` })
    .from(orders)
    .where(ordersListWhere(scopeToOrdersCondition(scope, extra), scope.orgIds));
  return n;
}

export async function countCustomers(scope: AnalyticsScope, extra: Extra = {}): Promise<number> {
  if (noOrgs(scope)) return 0;
  const [{ n }] = await db
    .select({ n: sql<number>`cast(count(distinct ${orders.userId}) as int)` })
    .from(orders)
    .where(ordersListWhere(scopeToOrdersCondition(scope, extra), scope.orgIds));
  return n;
}

