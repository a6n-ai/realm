import { createServerFn } from "@tanstack/react-start";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db/client";
import { deliveries, orders } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { deliveryService } from "@/lib/services/delivery.service";
import { orgScope } from "@/lib/tenant/org-scope";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { guard } from "./guarded";

export const loadDeliveryCharges = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ delivery: ["manage"] });
  const orgId = await resolveRequestOrg();
  const [baseCharge, deliveryStrategies, strategyGroups] = await Promise.all([
    deliveryService.getBaseDeliveryCharge(orgId),
    deliveryService.listDeliveryStrategies({ includeInactive: true, orgId }),
    deliveryService.listDeliveryStrategyGroups({ includeInactive: true, orgId }),
  ]);
  return { baseCharge, deliveryStrategies, strategyGroups };
});

export const loadDesignDemo = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
});

/** The short link of app/(dashboard)/dashboard/go/[id]: any delivery, order or old reference id to the order's Deliveries tab. */
export const goToOrder = createServerFn({ method: "GET" })
  .validator((raw: unknown) => String(raw).trim())
  .handler(async ({ data: id }) => {
    await guard({ order: ["read"] });
    // Same org scope as the order page, so an id from another franchise doesn't even resolve to its order id.
    const inScope = orgScope(orders.organizationId, await resolveSessionVisibleOrgIds(await getSession()));
    const match = id.startsWith("dlv_") ? eq(deliveries.publicId, id) : id.startsWith("ord_") ? eq(orders.publicId, id) : eq(orders.deploymentId, id);
    const [row] = id.startsWith("dlv_")
      ? await db.select({ publicId: orders.publicId }).from(deliveries).innerJoin(orders, eq(deliveries.orderId, orders.id)).where(and(match, inScope)).limit(1)
      : await db.select({ publicId: orders.publicId }).from(orders).where(and(match, inScope)).limit(1);
    if (!row) notFound();
    redirect(`/dashboard/orders/${row.publicId}?tab=deliveries`);
  });
