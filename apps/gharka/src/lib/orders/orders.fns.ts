import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { startWindow, toIso } from "../plan-builder";
import { validate } from "../schemas";
import { createDiscountService } from "../discounts/service";
import { createKitchenService } from "../kitchen/service";
import { createOrderSchema, dayActionSchema, orderIdSchema, orderListSchema } from "./schemas";
import { createOrderService } from "./service";

const svc = (organizationId: string) => createOrderService(depsFor(env).db, organizationId);

export const ordersFn = createServerFn({ method: "GET" })
  .validator(validate(orderListSchema))
  .handler(({ data }) =>
    read("order:read", async (actor) => {
      const o = svc(actor.organizationId);
      const [list, counts] = await Promise.all([o.list(data), o.counts()]);
      return { ...list, counts, page: data.page, canCreate: actor.permissions.includes("order:create") };
    }),
  );

export const orderFn = createServerFn({ method: "GET" })
  .validator(validate(orderIdSchema))
  .handler(({ data }) =>
    read("order:read", async (actor) => ({
      order: await svc(actor.organizationId).get(data.id),
      now: Date.now(),
      canUpdate: actor.permissions.includes("order:update"),
      canCancel: actor.permissions.includes("order:cancel"),
    })),
  );

/** What the New order form picks from: customers, their addresses, plans with prices, and the earliest start. */
export const newOrderDataFn = createServerFn({ method: "GET" }).handler(() =>
  read("order:create", async (actor) => {
    const db = depsFor(env).db;
    const [customers, addresses, plans, discounts] = await Promise.all([
      db.all<{ id: string; name: string; phone: string | null }>(sql`SELECT id, name, phone FROM customers WHERE organization_id = ${actor.organizationId} ORDER BY name COLLATE NOCASE`),
      db.all<{ id: string; customer_id: string; label: string; area: string; is_default: number }>(
        sql`SELECT id, customer_id, label, area, is_default FROM customer_addresses WHERE organization_id = ${actor.organizationId} ORDER BY is_default DESC, created_at`,
      ),
      createKitchenService(db, actor.organizationId).plans(),
      createDiscountService(db, actor.organizationId).active(),
    ]);
    return {
      customers,
      addresses: addresses.map((a) => ({ id: a.id, customerId: a.customer_id, label: `${a.label} · ${a.area}`, isDefault: a.is_default === 1 })),
      plans: plans.map((p) => ({ key: p.key, name: p.name, priceAed: p.priceAed })),
      discounts,
      earliest: toIso(startWindow(new Date()).earliest),
    };
  }),
);

export const createOrderFn = createServerFn({ method: "POST" })
  .validator(validate(createOrderSchema))
  .handler(({ data }) => refusing(WRITE("order:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const pauseDayFn = createServerFn({ method: "POST" })
  .validator(validate(dayActionSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).pauseDay(data.orderId, data.date, actor)));

export const resumeDayFn = createServerFn({ method: "POST" })
  .validator(validate(dayActionSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).resumeDay(data.orderId, data.date, actor)));

export const cancelOrderFn = createServerFn({ method: "POST" })
  .validator(validate(orderIdSchema))
  .handler(({ data }) => refusing(WRITE("order:cancel"), (actor) => svc(actor.organizationId).cancel(data.id, actor)));
