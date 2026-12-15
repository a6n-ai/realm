import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { enqueueNotification, type EnqueueInput } from "./enqueue.d1";
import { orderBrand, orderTemplateVars, type AppEvent } from "./events";

type Channel = NonNullable<EnqueueInput["channels"]>[number];

/** Customer notice about an order, with the `{{order.*}}` vars filled; a guest order (no user) sends nothing. */
export async function enqueueOrderNotice(
  db: Db,
  orderId: string,
  n: { event: AppEvent; title: string; body: string; dedupeKey: string; extra?: Record<string, string>; href?: string; channels?: Channel[]; vars?: (o: { code: string; customerName: string }) => Record<string, unknown> },
): Promise<void> {
  const [o] = await db
    .select({ userId: s.orders.userId, code: s.orders.deploymentId, name: s.users.name, planType: s.plans.planType })
    .from(s.orders)
    .leftJoin(s.users, eq(s.users.id, s.orders.userId))
    .leftJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(eq(s.orders.id, orderId))
    .limit(1);
  if (!o?.userId) return;
  await enqueueNotification(db, {
    event: n.event,
    recipientId: o.userId,
    title: n.title,
    body: n.body.replaceAll("{code}", o.code),
    href: n.href ?? "/me/deliveries",
    channels: n.channels,
    data: { ...(n.vars ? n.vars({ code: o.code, customerName: o.name || "there" }) : { order: orderTemplateVars(o.code, o.name, n.extra) }), ...orderBrand(o.planType) },
    dedupeKey: n.dedupeKey,
  });
}
