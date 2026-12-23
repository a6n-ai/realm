import { and, desc, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { inStatuses, PAID } from "./status";
import { planPaymentSql } from "./status-sql.d1";

/** The plan's own payments per order, newest first: an add-on request is not part of what the plan was paid. */
export async function orderPaymentStatuses(db: Db, orderIds: readonly string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (orderIds.length === 0) return map;
  const rows = await db
    .select({ orderId: s.payments.orderId, status: s.payments.status })
    .from(s.payments)
    .where(and(sql`${s.payments.orderId} in (select value from json_each(${JSON.stringify(orderIds)}))`, planPaymentSql))
    .orderBy(desc(s.payments.createdAt), desc(s.payments.id));
  for (const r of rows) {
    const list = map.get(r.orderId) ?? [];
    list.push(r.status);
    map.set(r.orderId, list);
  }
  return map;
}

/** The status that shows the plan was paid (money confirmed on any of its payments), else null. */
export const paidStatusOf = (statuses: readonly string[] | undefined): string | null =>
  statuses?.find((st) => inStatuses(PAID, st)) ?? null;
