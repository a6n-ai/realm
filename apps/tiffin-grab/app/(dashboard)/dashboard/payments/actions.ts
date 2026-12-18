"use server";

import { getSession } from "@/lib/auth/session.d1";
import { rejectPayment, updatePaymentReference, verifyPayment } from "@/lib/payments/verification";
import { currentUserId } from "@/lib/services/session-user.d1";
import { sendPaymentReminder } from "@/lib/payments/payment-reminder";
import type { ActionResult } from "@/lib/actions/action-result";
import { orderAction } from "@/lib/orders/order-action.d1";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { orders, users } from "@/db/d1/schema";
import { publishUserRefresh } from "@/lib/realtime/publish-inbox";

// finance:verify is separately grantable.
const FINANCE_VERIFY = { finance: ["verify"] };

/** Tells the customer's open tabs to refresh after their payment changed. */
async function refreshCustomerOf(orderId: string) {
  const [row] = await db
    .select({ userPublicId: users.publicId })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.publicId, orderId))
    .limit(1);
  if (row) publishUserRefresh(row.userPublicId);
}

export async function verifyPaymentAction(orderId: string, paymentPublicId: string): Promise<ActionResult> {
  const res = await orderAction(
    { guard: FINANCE_VERIFY, payment: paymentPublicId, orderPage: orderId, reach: { payments: true, wallet: true, dashboard: true, orderList: true } },
    async () => {
      const session = await getSession();
      await verifyPayment(paymentPublicId, { actorId: session?.user?.id ?? null });
    },
  );
  if ("ok" in res) await refreshCustomerOf(orderId);
  return res;
}

export async function rejectPaymentAction(orderId: string, paymentPublicId: string, note: string): Promise<ActionResult> {
  const res = await orderAction(
    { guard: FINANCE_VERIFY, payment: paymentPublicId, orderPage: orderId, reach: { payments: true, wallet: true } },
    async () => rejectPayment(paymentPublicId, note, await currentUserId()),
  );
  if ("ok" in res) await refreshCustomerOf(orderId);
  return res;
}

export async function updatePaymentReferenceAction(orderId: string, paymentPublicId: string, reference: string): Promise<ActionResult> {
  return orderAction({ guard: FINANCE_VERIFY, order: orderId, orderPage: orderId, reach: { payments: true } }, async () =>
    updatePaymentReference(orderId, paymentPublicId, reference, await currentUserId()),
  );
}

export async function sendPaymentReminderAction(orderId: string, paymentPublicId: string): Promise<ActionResult> {
  return orderAction({ guard: FINANCE_VERIFY, order: orderId, orderPage: orderId }, async () =>
    sendPaymentReminder(orderId, paymentPublicId, await currentUserId()),
  );
}
