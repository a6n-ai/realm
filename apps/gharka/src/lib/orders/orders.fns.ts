import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { startWindow, toIso } from "../plan-builder";
import { validate } from "../schemas";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { createDiscountService } from "../discounts/service";
import { createSettingsService } from "../settings/service";
import { createOrderSchema, dayActionSchema, orderIdSchema, orderListSchema } from "./schemas";
import { createOrderService } from "./service";

const svc = (organizationId: string) => createOrderService(depsFor(env).db, organizationId);
const rulesFor = (organizationId: string) => createSettingsService(depsFor(env).db, organizationId).rules();
const todayFor = async (organizationId: string) => toIso(startWindow(new Date(), await rulesFor(organizationId)).today);

export const ordersFn = createServerFn({ method: "GET" })
  .validator(validate(orderListSchema))
  .handler(({ data }) =>
    read("order:read", async (actor) => {
      const o = svc(actor.organizationId);
      const [list, counts, today, plans] = await Promise.all([o.list(data), o.counts(), todayFor(actor.organizationId), o.planOptions()]);
      return { ...list, counts, today, plans, canCreate: actor.permissions.includes("order:create") };
    }),
  );

export const orderFn = createServerFn({ method: "GET" })
  .validator(validate(orderIdSchema))
  .handler(({ data }) =>
    read("order:read", async (actor) => ({
      order: await svc(actor.organizationId).get(data.id),
      now: Date.now(),
      today: await todayFor(actor.organizationId),
      canUpdate: actor.permissions.includes("order:update"),
      canCancel: actor.permissions.includes("order:cancel"),
    })),
  );

/** What the New order form picks from: customers, their addresses, meal sizes with prices, and the earliest start. */
export const newOrderDataFn = createServerFn({ method: "GET" }).handler(() =>
  read("order:create", async (actor) => {
    const db = depsFor(env).db;
    const rules = await rulesFor(actor.organizationId);
    const pricing = createDiscountService(db, actor.organizationId);
    const [customers, addresses, mealSizes, discounts, maxDiscountPct, options] = await Promise.all([
      db.all<{ id: string; name: string; phone: string | null }>(sql`SELECT id, name, phone FROM customers WHERE organization_id = ${actor.organizationId} ORDER BY name COLLATE NOCASE`),
      db.all<{ id: string; customer_id: string; label: string; area: string; is_default: number }>(
        sql`SELECT id, customer_id, label, area, is_default FROM customer_addresses WHERE organization_id = ${actor.organizationId} ORDER BY is_default DESC, created_at`,
      ),
      svc(actor.organizationId).mealSizes(),
      pricing.active(toIso(startWindow(new Date(), rules).today)),
      pricing.cap(),
      createDeliveryOptionsService(db, actor.organizationId).list(),
    ]);
    return {
      customers,
      addresses: addresses.map((a) => ({ id: a.id, customerId: a.customer_id, label: `${a.label} · ${a.area}`, isDefault: a.is_default === 1 })),
      mealSizes,
      discounts,
      maxDiscountPct,
      rules,
      frequencies: options.frequencies.filter((f) => f.active),
      durations: options.durations.filter((d) => d.active).map((d) => d.days),
      earliest: toIso(startWindow(new Date(), rules).earliest),
    };
  }),
);

export const createOrderFn = createServerFn({ method: "POST" })
  .validator(validate(createOrderSchema))
  .handler(({ data }) => refusing(WRITE("order:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const startOrderFn = createServerFn({ method: "POST" })
  .validator(validate(orderIdSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).start(data.id, actor)));

export const pauseDayFn = createServerFn({ method: "POST" })
  .validator(validate(dayActionSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).pauseDay(data.orderId, data.date, actor)));

export const resumeDayFn = createServerFn({ method: "POST" })
  .validator(validate(dayActionSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).resumeDay(data.orderId, data.date, actor)));

export const cancelOrderFn = createServerFn({ method: "POST" })
  .validator(validate(orderIdSchema))
  .handler(({ data }) => refusing(WRITE("order:cancel"), (actor) => svc(actor.organizationId).cancel(data.id, actor)));
