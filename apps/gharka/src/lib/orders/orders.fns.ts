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
import { createMenuService } from "../menu/service";
import { changeDaysSchema, chooseDishSchema, myDaySchema, quoteSchema } from "../subscribe/schemas";
import { createOrderSchema, dayActionSchema, moveDaySchema, orderIdSchema, orderListSchema, orderSlotSchema, orderStartSchema, orderNotesSchema, orderAddressSchema, orderOwnerSchema, activitySchema, dayAddressSchema, lookoutSchema } from "./schemas";
import { createOwnerService } from "../owners/service";
import { createOrderService, withoutContact } from "./service";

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
    read("order:read", async (actor) => {
      const db = depsFor(env).db;
      const canUpdate = actor.permissions.includes("order:update");
      const canSeeContact = actor.permissions.includes("customer:read");
      const full = await svc(actor.organizationId).get(data.id, actor.permissions.includes("payment:read"), actor.permissions.includes("inquiry:read"));
      const order = full && !canSeeContact ? withoutContact(full) : full;
      // What the edit controls pick from goes only to someone who may edit.
      const addresses =
        canUpdate && canSeeContact && order
          ? await db.all<{ id: string; label: string; area: string }>(sql`SELECT id, label, area FROM customer_addresses
              WHERE customer_id = ${order.customerId} AND organization_id = ${actor.organizationId} ORDER BY is_default DESC, created_at`)
          : [];
      return {
        order,
        now: Date.now(),
        timeZone: (await rulesFor(actor.organizationId)).timeZone,
        today: await todayFor(actor.organizationId),
        canUpdate,
        canCancel: actor.permissions.includes("order:cancel"),
        canSeeContact,
        canAddAddress: canUpdate && canSeeContact && actor.permissions.includes("customer:update"),
        slots: await createSettingsService(db, actor.organizationId).deliverySlots(),
        moveTo: canUpdate ? await svc(actor.organizationId).moveOptions(data.id) : {},
        addresses: addresses.map((a) => ({ id: a.id, label: `${a.label} · ${a.area}` })),
        staff: canUpdate ? await createOwnerService(db, actor.organizationId).staff() : [],
      };
    }),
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

export const moveDayFn = createServerFn({ method: "POST" })
  .validator(validate(moveDaySchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).moveDay(data.orderId, data.date, data.to, actor)));

export const changeDaysFn = createServerFn({ method: "POST" })
  .validator(validate(changeDaysSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).changeDays(data.orderId, data, actor)));

/** One day's dishes and what else each meal could be; null when that week's menu is not released. */
export const orderDayFn = createServerFn({ method: "GET" })
  .validator(validate(myDaySchema))
  .handler(({ data }) => read("order:read", (actor) => createMenuService(depsFor(env).db, actor.organizationId).orderDay(data.orderId, data.date)));

export const chooseDishFn = createServerFn({ method: "POST" })
  .validator(validate(chooseDishSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => createMenuService(depsFor(env).db, actor.organizationId).choose(data.orderId, data.date, data.category, data.dishId, actor)));

export const setStartDateFn = createServerFn({ method: "POST" })
  .validator(validate(orderStartSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setStartDate(data.id, data.start, actor)));

export const setNotesFn = createServerFn({ method: "POST" })
  .validator(validate(orderNotesSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setNotes(data.id, data.notes, actor)));

export const setAddressFn = createServerFn({ method: "POST" })
  .validator(validate(orderAddressSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setAddress(data.id, data.addressId, actor)));

export const setDayAddressFn = createServerFn({ method: "POST" })
  .validator(validate(dayAddressSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setDayAddress(data.orderId, data.date, data.addressId, actor)));

export const setLookoutFn = createServerFn({ method: "POST" })
  .validator(validate(lookoutSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setLookout(data.id, data.flag, actor)));

export const setOwnerFn = createServerFn({ method: "POST" })
  .validator(validate(orderOwnerSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), (actor) => svc(actor.organizationId).setOwner(data.id, data.userId, actor)));

export const activityFn = createServerFn({ method: "GET" })
  .validator(validate(activitySchema))
  .handler(({ data }) => read("order:read", (actor) => svc(actor.organizationId).activityPage(data.id, data, actor.permissions.includes("payment:read"), !actor.permissions.includes("customer:read"))));

export const cancelOrderFn = createServerFn({ method: "POST" })
  .validator(validate(orderIdSchema))
  .handler(({ data }) => refusing(WRITE("order:cancel"), (actor) => svc(actor.organizationId).cancel(data.id, actor)));
