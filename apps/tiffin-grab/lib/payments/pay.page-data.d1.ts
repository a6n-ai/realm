import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { cardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { resolveProvince } from "@/lib/tax/canada";
import { shapePay } from "./pay.shape";

/** The card payment page of the session user's own payment; null for anyone else's, as for an unknown id. */
export async function payPageDataD1(db: Db, sessionUserId: string, paymentId: string, isReturn: boolean) {
  const [row] = await db
    .select({ pay: s.payments, order: s.orders, meal: s.mealSizes.name, plan: s.plans.name })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(eq(s.payments.id, paymentId), eq(s.orders.userId, sessionUserId)))
    .limit(1);
  if (!row) return null;
  const ctx = await cardCheckoutContext(db, sessionUserId, resolveProvince({ postalCode: row.order.postalCode }), row.order);
  return shapePay(paymentId, row, ctx, isReturn);
}
