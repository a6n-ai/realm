import { redirect } from "@/lib/web/navigation";
import { and, eq } from "drizzle-orm";
import { AuthError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session.d1";
import { currentUserId } from "@/lib/services/session-user.d1";

/** The signed-in user (any role: the name is the PG one), or the error the caller chose. */
export async function requireCustomer(err: Error = new AuthError()) {
  const session = await getSession();
  if (!session?.user) throw err;
  return session.user;
}

/** The signed-in user's id. On D1 the id is the public id. */
export async function requireCustomerId(err: Error = new AuthError()): Promise<string> {
  const id = await currentUserId();
  if (id == null) throw err;
  return id;
}

export async function requireCustomerSession(callbackUrl?: string) {
  const session = await getSession();
  if (!session?.user) redirect(callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login");
  return session;
}

export async function requireCustomerIdOrRedirect(): Promise<string> {
  const id = await currentUserId();
  if (id == null) redirect("/login");
  return id;
}

export async function ownsPayment(paymentId: string, userId: string): Promise<boolean> {
  const [owned] = await db
    .select({ id: s.payments.id })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(eq(s.payments.id, paymentId), eq(s.orders.userId, userId)))
    .limit(1);
  return !!owned;
}

export async function findOwnedPayment(paymentId: string, userId: string) {
  const [row] = await db
    .select({ pay: s.payments, order: s.orders, meal: s.mealSizes.name, plan: s.plans.name })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(eq(s.payments.id, paymentId), eq(s.orders.userId, userId)))
    .limit(1);
  return row;
}

export async function ownedOrderId(orderId: string, userId: string): Promise<string | undefined> {
  const [row] = await db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.id, orderId), eq(s.orders.userId, userId))).limit(1);
  return row?.id;
}
