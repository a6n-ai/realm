// D1 sibling of order-submitted.ts. Offline claim funnel event (not Purchase): fires when the customer submits proof or a reference, uses the
// attribution stored at checkout (never claim-request headers) and is skipped when analytics consent was denied there. Never throws.
import { createLogger } from "@foundry/commons/logger";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { siteForPlanType } from "@/lib/brand";
import { dedupeExternalId } from "./external-id";
import { orderSubmittedEventId } from "./event-ids";
import type { MetaPurchaseDeps } from "./purchase.d1";
import type { MetaAttribution } from "./types";

const log = createLogger("meta-order-submitted");

export async function sendMetaOrderSubmittedD1(db: Db, paymentId: string, deps: Pick<MetaPurchaseDeps, "send" | "currency">): Promise<void> {
  try {
    const [pay] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
    if (!pay || pay.status !== "pending_verification") return;
    const [order] = await db.select().from(s.orders).where(eq(s.orders.id, pay.orderId)).limit(1);
    if (!order) return;
    const attr = (order.metaAttribution ?? null) as MetaAttribution | null;
    if (attr?.consent === false) { log.info({ paymentId }, "meta order_submitted skipped: no analytics consent"); return; }
    const [[user], [meal], [plan]] = await Promise.all([
      order.userId ? db.select({ id: s.users.id, email: s.users.email, phone: s.users.phone, name: s.users.name, province: s.users.province }).from(s.users).where(eq(s.users.id, order.userId)).limit(1) : Promise.resolve([] as never[]),
      db.select({ key: s.mealSizes.key, id: s.mealSizes.id }).from(s.mealSizes).where(eq(s.mealSizes.id, order.mealSizeId)).limit(1),
      db.select({ key: s.plans.key, planType: s.plans.planType, foodCategory: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, order.planId)).limit(1),
    ]);
    const contentIds = [plan?.key, meal?.key ?? meal?.id].filter((x): x is string => !!x);
    await deps.send({
      eventName: "order_submitted",
      eventId: orderSubmittedEventId(pay.id),
      eventSourceUrl: attr?.eventSourceUrl,
      eventTime: Math.floor((pay.claimedAt ?? Date.now()) / 1000),
      userData: {
        email: user?.email, phone: user?.phone, fullName: order.fullName || user?.name, city: order.city, province: user?.province, postalCode: order.postalCode, country: "ca",
        externalId: dedupeExternalId((attr as { externalId?: string } | null)?.externalId, user?.id),
        clientIpAddress: attr?.clientIpAddress, clientUserAgent: attr?.clientUserAgent, fbp: attr?.fbp, fbc: attr?.fbc,
      },
      customData: {
        value: Number(pay.amount) + Number(pay.surchargeAmount ?? 0),
        currency: await deps.currency(),
        order_id: order.id,
        ...(contentIds.length ? { content_ids: contentIds, content_type: "product" } : {}),
        ...(plan ? { content_name: plan.foodCategory } : {}),
        num_items: order.tiffinCount,
      },
    }, siteForPlanType(plan?.planType));
  } catch (err) {
    log.error({ err, paymentId }, "meta order_submitted send failed");
  }
}
