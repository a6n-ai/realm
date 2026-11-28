import { eq } from "drizzle-orm";
import { NotFoundError } from "@foundry/commons";
import { db } from "@/db/client";
import { mealSizes, orders, plans, users } from "@/db/schema";
import { enqueueNotification } from "@/lib/notifications/enqueue";
import { orderBrand, orderTemplateVars } from "@/lib/notifications/events";
import { signedReceiptUrl } from "./receipt-link";
import { BRANDS, siteForPlanType } from "@/lib/brand";

/** Queue the order's receipt email (PDF attached) to the order's owner. Callers do the access check. */
export async function emailOrderReceipt(orderPublicId: string, now = Date.now()): Promise<void> {
  const [o] = await db
    .select({ publicId: orders.publicId, deploymentId: orders.deploymentId, userId: orders.userId, name: users.name, mealSize: mealSizes.name, planType: plans.planType })
    .from(orders)
    .innerJoin(mealSizes, eq(mealSizes.id, orders.mealSizeId))
    .leftJoin(plans, eq(plans.id, orders.planId))
    .leftJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.publicId, orderPublicId))
    .limit(1);
  if (!o?.userId) throw new NotFoundError("Order not found");
  await db.transaction((tx) =>
    enqueueNotification(tx, {
      event: "order_receipt",
      recipientId: o.userId!,
      title: "Your receipt",
      body: `Receipt for order ${o.deploymentId}`,
      href: "/me/wallet?tab=bills",
      data: { order: orderTemplateVars(o.deploymentId, o.name, { mealSize: o.mealSize }), ...orderBrand(o.planType) },
      // Throws without an origin: a receipt email with no receipt is worse than an error.
      attachments: [{ filename: `${BRANDS[siteForPlanType(o.planType)].compact}-receipt-${o.deploymentId}.pdf`, url: signedReceiptUrl(o.publicId), contentType: "application/pdf" }],
      // One per order per minute, so repeat taps don't send a stack of the same email.
      dedupeKey: `order_receipt:${o.publicId}:${Math.floor(now / 60_000)}`,
    }),
  );
}
