import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { ordersListWhere } from "@/lib/orders/queries.d1";
import {
  ORDER_FACET_FIELDS,
  scopeToOrdersCondition,
  type OrderCountExtra,
  type OrderFacetField,
} from "./orders.pure";
import { intCount, noOrgs } from "./scope.d1";

export { ORDER_FACET_FIELDS, scopeToOrdersCondition, type OrderFacetField };

/** Same where as listOrdersPage, so this equals the listing's total. */
export async function countOrders(db: Db, scope: AnalyticsScope, extra: OrderCountExtra = {}): Promise<number> {
  if (noOrgs(scope)) return 0;
  const [row] = await db
    .select({ n: intCount })
    .from(s.orders)
    .where(ordersListWhere(db, scopeToOrdersCondition(scope, extra), scope.orgIds));
  return row?.n ?? 0;
}

export async function countCustomers(db: Db, scope: AnalyticsScope, extra: OrderCountExtra = {}): Promise<number> {
  if (noOrgs(scope)) return 0;
  const [row] = await db
    .select({ n: sql<number>`cast(count(distinct ${s.orders.userId}) as integer)` })
    .from(s.orders)
    .where(ordersListWhere(db, scopeToOrdersCondition(scope, extra), scope.orgIds));
  return row?.n ?? 0;
}
