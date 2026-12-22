import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import type { SortState } from "@foundry/design-system/list-sort";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { orderPaymentStatuses } from "@/lib/payments/order-payments.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { ordersListWhere, type OrdersListOpts } from "./queries.d1";
import type { OrderListRow, OrderSortColumn } from "./orders.service.d1";

const SORT_COL = {
  name: s.orders.fullName,
  deployment: s.orders.deploymentId,
  status: s.orders.status,
  start: s.orders.startDate,
  total: s.orders.total,
  created: s.orders.createdAt,
  flagged: s.orders.lookOutAt,
} as const;

// The count runs on the base orders table alone with the identical where, so the nullable owner join can't inflate it.
export async function listOrdersPage(
  db: Db,
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<OrderSortColumn>,
  visible: Visible,
  opts: OrdersListOpts & { hidePayments?: boolean } = {},
): Promise<Page<OrderListRow>> {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };
  const where = ordersListWhere(db, condition, visible, opts);
  const col = SORT_COL[sort.column] ?? s.orders.createdAt;
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        id: s.orders.id,
        publicId: s.orders.id,
        deploymentId: s.orders.deploymentId,
        fullName: s.orders.fullName,
        city: s.orders.city,
        planKey: s.plans.key,
        status: s.orders.status,
        startDate: s.orders.startDate,
        total: s.orders.total,
        createdAt: s.orders.createdAt,
        ownerId: s.users.id,
        ownerName: s.users.name,
        trialLength: s.orders.trialLength,
        lookOutAt: s.orders.lookOutAt,
        lookOutNote: s.orders.lookOutNote,
        freeTiffins: s.orders.complimentaryTiffins,
      })
      .from(s.orders)
      .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .leftJoin(s.users, eq(s.orders.currentOwner, s.users.id))
      .where(where)
      .orderBy(...pageOrderD1(sort.dir, col, s.orders.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(s.orders).where(where),
  ]);
  // One payment status per order (newest wins) for the admin badge overlay; the list query stays free of a multiplying payments join.
  const paymentByOrder = new Map<string, string>();
  if (rows.length > 0 && !opts.hidePayments) {
    for (const [orderId, statuses] of await orderPaymentStatuses(db, rows.map((r) => r.id))) paymentByOrder.set(orderId, statuses[0]!);
  }
  const items: OrderListRow[] = rows.map((r) => ({
    publicId: r.publicId,
    deploymentId: r.deploymentId,
    fullName: r.fullName,
    city: r.city,
    planKey: r.planKey,
    status: r.status,
    paymentStatus: paymentByOrder.get(r.id) ?? null,
    startDate: r.startDate,
    total: r.total,
    createdAt: r.createdAt,
    ownerId: r.ownerId ?? null,
    ownerName: r.ownerName ?? null,
    trial: r.trialLength != null,
    lookOut: r.lookOutAt != null,
    lookOutNote: r.lookOutNote,
    lookOutAt: r.lookOutAt,
    freeTiffins: r.freeTiffins,
  }));
  return { items, page: page.page, size: page.size, total: counted?.count ?? 0 };
}

export async function countLookOutOrders(db: Db, visible: Visible): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const [row] = await db.select({ count: sql<number>`cast(count(*) as integer)` }).from(s.orders).where(and(isNotNull(s.orders.lookOutAt), orgScope(s.orders.organizationId, visible)));
  return row?.count ?? 0;
}
