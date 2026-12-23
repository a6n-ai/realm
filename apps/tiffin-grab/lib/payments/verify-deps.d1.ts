// The real seams for settling a payment on D1: what verifyPayment and the add-on settle take as arguments, and the side effects of a refund.
// Every function takes the Db it was handed; nothing here reads the global db at load.
import { formatMoney } from "@foundry/commons";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { receiptAttachments } from "@/lib/billing/receipt-link";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { shiftMissedDeliveries } from "@/lib/deliveries/calendar/shift-missed";
import { enqueueNotification, enqueueStaffNotification } from "@/lib/notifications/enqueue.d1";
import { enqueueOrderNotice } from "@/lib/notifications/order-notice.d1";
import { removeStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import type { AddonDeps } from "@/lib/orders/addon-settle.d1";
import { decideAddonD1 } from "@/lib/orders/order-addons.d1";
import { startDepsD1 } from "@/lib/orders/start-deps.d1";
import { paymentTemplateVars, receiptVars } from "@/lib/payments/email-vars";
import { refundStripePayment } from "@/lib/payments/stripe-charge.d1";
import { reverseRewardsStmts } from "@/lib/payments/reward-reversal.d1";
import type { RefundSideEffects } from "@/lib/payments/d1-seams";
import type { VerifyDeps } from "@/lib/payments/verify.d1";
import { getAppSettingsD1, loadAwardConfigsD1 } from "@/lib/settings/settings.d1";

export function verifyDepsD1(calendar: CalendarDeps): VerifyDeps {
  return {
    start: startDepsD1(calendar),
    async loadCoupon(db, id) {
      const [c] = await db.select().from(s.coupons).where(eq(s.coupons.id, id)).limit(1);
      return c ? { id: c.id, code: c.code, kind: c.kind, maxRedemptions: c.maxRedemptions, maxPerUser: c.maxPerUser, ownerUserId: c.ownerUserId, istDate: c.istDate } : null;
    },
    awardConfigs: (db) => loadAwardConfigsD1(db),
    async shiftMissedDeliveries(db, orderId, actorId) {
      await removeStopsBestEffort(db, await shiftMissedDeliveries(db, orderId, actorId, calendar));
    },
    async notifyApproved(db, order, paymentId) {
      if (!order.userId) return;
      const [[pay], [full], [user]] = await Promise.all([
        db.select().from(s.payments).where(eq(s.payments.id, paymentId)).limit(1),
        db.select().from(s.orders).where(eq(s.orders.id, order.id)).limit(1),
        db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, order.userId)).limit(1),
      ]);
      if (!pay || !full) return;
      const [freq] = await db.select({ weekdays: s.deliveryFrequencies.weekdays }).from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, full.frequencyId)).limit(1);
      const snap = (full.pricingSnapshot ?? {}) as { taxLines?: { name: string; ratePct: number; amount: number }[] };
      await enqueueNotification(db, {
        event: "payment_approved",
        recipientId: order.userId,
        title: "Payment confirmed",
        body: `Your payment of ${formatMoney(Number(pay.amount) + (pay.method === "stripe" ? Number(pay.surchargeAmount) : 0))} for order ${full.deploymentId} is confirmed.`,
        href: "/me/wallet?tab=bills",
        data: {
          payment: {
            ...paymentTemplateVars(pay as never, full.deploymentId, user?.name),
            ...receiptVars(pay as never, snap.taxLines ?? []),
            startDate: full.startDate,
            durationWeeks: full.durationWeeks,
            deliveryDays: (freq?.weekdays ?? []).join(", "),
            eatingDays: (full.eatingDays ?? []).join(", "),
          },
        },
        dedupeKey: `payment_approved:${pay.id}`,
        attachments: receiptAttachments({ publicId: full.id, deploymentId: full.deploymentId }),
      } as never);
    },
  };
}

export function addonDepsD1(): AddonDeps {
  return {
    decide: async (db, payment) => decideAddonD1(db, payment, { loadSnapshot: async (orgId) => loadCatalogSnapshotD1(db, await getAppSettingsD1(db), orgId) }),
    refund: (paymentId, cents, reason) => refundStripePayment(paymentId, (cents / 100).toFixed(2), reason, null),
    async flag(db, orderId, text, key) {
      const [o] = await db.select({ organizationId: s.orders.organizationId, deploymentId: s.orders.deploymentId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
      if (!o) return;
      await enqueueStaffNotification(db, { organizationId: o.organizationId, title: "Add-on payment needs attention", body: `${text} · order ${o.deploymentId}`, href: `/dashboard/orders/${orderId}`, dedupeKey: key });
    },
  };
}

export function refundEffectsD1(): RefundSideEffects {
  return {
    staffNotice: (db, input) => enqueueStaffNotification(db, input),
    orderNotice: (db, orderId, input) => enqueueOrderNotice(db, orderId, input),
    reverseRewards: async (_db, i) => reverseRewardsStmts(i).map((st) => st as { sql: string; params: unknown[] }),
  };
}
