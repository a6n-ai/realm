// D1 sibling of email-receipt.ts. The access check the PG version left to its callers is inside: the order is read through the actor, so a
// receipt for an order the actor cannot see is "Order not found", never mailed. The receipt link signer is injected (it needs the app secret).
import { NotFoundError, ValidationError } from "@foundry/commons";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { BRANDS, siteForPlanType } from "@/lib/brand";
import { commit } from "@/lib/menu/batch.d1";
import { noticeStatementsD1, type StreamFor } from "@/lib/notifications/enqueue.d1";
import { orderBrand, orderTemplateVars } from "@/lib/notifications/events";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

/** The order's own customer, or staff who see its organization. Both come from the session, never from input. */
export type ReceiptActor = { kind: "customer"; userId: string } | { kind: "staff"; userId: string; visible: Visible };

export type ReceiptDeps = { signedReceiptUrl(orderId: string): string; streamFor?: StreamFor; now?: number };

/** Queue the order's receipt email (PDF attached) to the order's owner. At most one per order per minute. */
export async function emailOrderReceipt(db: Db, actor: ReceiptActor, orderId: string, deps: ReceiptDeps): Promise<void> {
  if (actor.kind === "staff" && noVisibleOrgs(actor.visible)) throw new NotFoundError("Order not found");
  const scope = actor.kind === "customer" ? eq(s.orders.userId, actor.userId) : orgScope(s.orders.organizationId, actor.visible);
  const [o] = await db.select({ id: s.orders.id, deploymentId: s.orders.deploymentId, userId: s.orders.userId, name: s.users.name, mealSize: s.mealSizes.name, planType: s.plans.planType })
    .from(s.orders).innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId)).leftJoin(s.plans, eq(s.plans.id, s.orders.planId)).leftJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(eq(s.orders.id, orderId), scope)).limit(1);
  if (!o?.userId) throw new NotFoundError("Order not found");
  const now = deps.now ?? Date.now();
  const stmts = await noticeStatementsD1(db, {
    event: "order_receipt", recipientId: o.userId, title: "Your receipt", body: `Receipt for order ${o.deploymentId}`, href: "/me/wallet?tab=bills",
    data: { order: orderTemplateVars(o.deploymentId, o.name, { mealSize: o.mealSize }), ...orderBrand(o.planType) },
    // The signer throws without an origin: a receipt email with no receipt is worse than an error.
    attachments: [{ filename: `${BRANDS[siteForPlanType(o.planType)].name}-receipt-${o.deploymentId}.pdf`, url: deps.signedReceiptUrl(o.id), contentType: "application/pdf" }],
    dedupeKey: `order_receipt:${o.id}:${Math.floor(now / 60_000)}`,
  }, { now, streamFor: deps.streamFor });
  if (!stmts.length) throw new ValidationError("This customer has no email address to send the receipt to");
  await commit(db, stmts, () => new ValidationError("Could not queue the receipt"));
}
