import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { startWindow, toIso } from "../plan-builder";
import { validate } from "../schemas";
import { createOrderPeriodsService } from "../delivery-options/service";
import { createSettingsService } from "../settings/service";
import { publicQuote } from "../subscribe/public";
import { quoteSchema } from "../subscribe/schemas";
import { createOrderSchema, dayActionSchema, orderIdSchema, orderListSchema, orderSlotSchema } from "./schemas";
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
      slots: await createSettingsService(depsFor(env).db, actor.organizationId).deliverySlots(),
    })),
  );

/** What the New order form picks from: customers, their addresses, meal sizes with prices, and the earliest start. */
export const newOrderDataFn = createServerFn({ method: "GET" }).handler(() =>
  read("order:create", async (actor) => {
    const db = depsFor(env).db;
    const rules = await rulesFor(actor.organizationId);
    const [customers, addresses, mealSizes, periods, slots] = await Promise.all([
      db.all<{ id: string; name: string; phone: string | null }>(sql`SELECT id, name, phone FROM customers WHERE organization_id = ${actor.organizationId} ORDER BY name COLLATE NOCASE`),
      db.all<{ id: string; customer_id: string; label: string; area: string; is_default: number }>(
        sql`SELECT id, customer_id, label, area, is_default FROM customer_addresses WHERE organization_id = ${actor.organizationId} ORDER BY is_default DESC, created_at`,
      ),
      svc(actor.organizationId).mealSizes(),
      createOrderPeriodsService(db, actor.organizationId).list(),
      createSettingsService(db, actor.organizationId).deliverySlots(),
    ]);
    return {
      customers,
      slots,
      addresses: addresses.map((a) => ({ id: a.id, customerId: a.customer_id, label: `${a.label} · ${a.area}`, isDefault: a.is_default === 1 })),
      mealSizes,
      rules,
      periods: periods.filter((p) => p.active),
      earliest: toIso(startWindow(new Date(), rules).earliest),
    };
  }),
);

/** The server's price for the New order form, from the staff member's own kitchen. */
export const orderQuoteFn = createServerFn({ method: "GET" })
  .validator(validate(quoteSchema))
  .handler(({ data }) => read("order:create", (actor) => publicQuote(depsFor(env).db, actor.organizationId, data)));

export const createOrderFn = createServerFn({ method: "POST" })
  .validator(validate(createOrderSchema))
  .handler(({ data }) => refusing(WRITE("order:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const setOrderSlotFn = createServerFn({ method: "POST" })
  .validator(validate(orderSlotSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setSlot(data.id, data.slot, actor)));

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
