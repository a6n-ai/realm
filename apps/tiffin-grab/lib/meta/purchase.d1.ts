// D1 sibling of purchase.ts. The PG "SELECT ... FOR UPDATE then stamp" transaction becomes ONE conditional UPDATE .. RETURNING: whichever
// caller stamps meta_purchase_sent_at wins and sends, every other caller (retry, replay, two forwarders) gets no row and returns. The stamp
// still lands before the network call, so a retry cannot double-fire. The caller names only a payment; the order, customer and plan are
// read through it, never taken from input.
import { createLogger } from "@foundry/commons/logger";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { siteForPlanType } from "@/lib/brand";
import { PAID } from "@/lib/payments/status";
import { dedupeExternalId } from "./external-id";
import type { MetaAttribution } from "./types";

const log = createLogger("meta-purchase");

/** The Meta call and the app currency, injected: the CAPI client and settings are not on D1. */
export type MetaPurchaseDeps = {
  send(args: Record<string, unknown>, site: ReturnType<typeof siteForPlanType>): Promise<void>;
  currency(): Promise<string>;
  now?: number;
};

/** Purchase CAPI once, only after money settles. Skips renewals, non-first payments and denied consent. Never throws. */
export async function sendMetaPurchaseOnce(db: Db, paymentId: string, deps: MetaPurchaseDeps): Promise<void> {
  try {
    const [pay] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
    if (!pay || pay.metaPurchaseSentAt != null || !(PAID as readonly string[]).includes(pay.status)) return;
    const [first] = await db.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.orderId, pay.orderId)).orderBy(asc(s.payments.createdAt), asc(s.payments.id)).limit(1);
    if (!first || first.id !== pay.id) return;
    const [order] = await db.select().from(s.orders).where(eq(s.orders.id, pay.orderId)).limit(1);
    if (!order) return;
    if (!order.metaPurchaseEligible) { log.info({ paymentId, orderId: order.id }, "meta purchase skipped: renewal"); return; }
    const attr = (order.metaAttribution ?? null) as MetaAttribution | null;
    // Consent denied: leave the once-flag unburned, a later verify must not find it spent by a no-op.
    if (attr?.consent === false) { log.info({ paymentId }, "meta purchase skipped: no analytics consent"); return; }

    const claimedAt = deps.now ?? Date.now();
    const won = await db.update(s.payments).set({ metaPurchaseSentAt: claimedAt })
      .where(and(eq(s.payments.id, pay.id), isNull(s.payments.metaPurchaseSentAt), inArray(s.payments.status, [...PAID])))
      .returning({ id: s.payments.id });
    if (!won.length) return;

    const [[user], [meal], [plan]] = await Promise.all([
      order.userId ? db.select({ id: s.users.id, email: s.users.email, phone: s.users.phone, name: s.users.name, province: s.users.province }).from(s.users).where(eq(s.users.id, order.userId)).limit(1) : Promise.resolve([undefined]),
      db.select({ key: s.mealSizes.key, id: s.mealSizes.id }).from(s.mealSizes).where(eq(s.mealSizes.id, order.mealSizeId)).limit(1),
      db.select({ key: s.plans.key, planType: s.plans.planType, foodCategory: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, order.planId)).limit(1),
    ]);
    const value = Number(pay.amount) + Number(pay.surchargeAmount ?? 0);
    const settledMs = pay.capturedAt ?? pay.claimedAt ?? claimedAt;
    const contentIds = [plan?.key, meal?.key ?? meal?.id].filter((x): x is string => !!x);
    await deps.send({
      eventName: "Purchase",
      eventId: pay.id,
      eventSourceUrl: attr?.eventSourceUrl,
      eventTime: Math.floor(settledMs / 1000),
      userData: {
        email: user?.email, phone: user?.phone, fullName: order.fullName || user?.name, city: order.city, province: user?.province, postalCode: order.postalCode, country: "ca",
        externalId: dedupeExternalId((attr as { externalId?: string } | null)?.externalId, user?.id),
        clientIpAddress: attr?.clientIpAddress, clientUserAgent: attr?.clientUserAgent, fbp: attr?.fbp, fbc: attr?.fbc,
      },
      customData: {
        value, currency: await deps.currency(), order_id: order.id,
        ...(contentIds.length ? { content_ids: contentIds, content_type: "product" } : {}),
        ...(plan ? { content_name: plan.foodCategory } : {}),
        num_items: order.tiffinCount,
      },
    }, siteForPlanType(plan?.planType));
  } catch (err) {
    log.error({ err, paymentId }, "meta purchase claim/send failed");
  }
}
