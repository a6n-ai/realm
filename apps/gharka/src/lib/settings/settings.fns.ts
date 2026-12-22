import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { deliveryDaysLabel } from "../rules";
import { read, readAny, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { cutoffChangeSchema, deliverySlotsSchema, holidaySchema, idSchema, moveWindowSchema, pauseLimitsSchema, saveGeneralSchema, supportHoursSchema, vatSchema } from "./schemas";
import { createSettingsService } from "./service";
import { createOrderService } from "../orders/service";

const svc = (org: string) => createSettingsService(depsFor(env).db, org);

/** What the console's clock runs on; any staff member may read it. */
const orders = (organizationId: string) => createOrderService(depsFor(env).db, organizationId);

export const staffRulesFn = createServerFn({ method: "GET" }).handler(() => readAny((actor) => svc(actor.organizationId).rules()));

/** Everything the Cutoff and Holidays pages show. */
export const deliverySettingsFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => {
    const s = svc(actor.organizationId);
    const [general, rules, changes, holidays, pauseLimits, moveWindowDays, vatBps, deliverySlots] = await Promise.all([s.general(), s.rules(), s.listCutoffChanges(), s.listHolidays(), s.pauseLimits(), s.moveWindowDays(), s.vatBps(), s.deliverySlots()]);
    // Set once order periods name the delivery days; the stored days are then only for older orders.
    const periodDays = rules.kitchenDays ? deliveryDaysLabel(rules) : null;
    return { general, periodDays, changes, holidays, pauseLimits, moveWindowDays, vatBps, deliverySlots, canUpdate: actor.permissions.includes("settings:update") };
  }),
);

export const saveGeneralFn = createServerFn({ method: "POST" })
  .validator(validate(saveGeneralSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), async (actor) => (await svc(actor.organizationId).saveGeneral(data, actor), { ok: true as const })));

export const savePauseLimitsFn = createServerFn({ method: "POST" })
  .validator(validate(pauseLimitsSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), async (actor) => (await svc(actor.organizationId).savePauseLimits(data, actor), { ok: true as const })));

export const saveMoveWindowFn = createServerFn({ method: "POST" })
  .validator(validate(moveWindowSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), async (actor) => (await svc(actor.organizationId).saveMoveWindow(data.moveWindowDays, actor), { ok: true as const })));

export const saveDeliverySlotsFn = createServerFn({ method: "POST" })
  .validator(validate(deliverySlotsSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), async (actor) => (await svc(actor.organizationId).saveDeliverySlots(data.slots, actor), { ok: true as const })));

export const saveVatFn = createServerFn({ method: "POST" })
  .validator(validate(vatSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), async (actor) => (await svc(actor.organizationId).saveVat(data.vatBps, actor), { ok: true as const })));

export const createCutoffChangeFn = createServerFn({ method: "POST" })
  .validator(validate(cutoffChangeSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).createCutoffChange(data, actor)));

export const cancelCutoffChangeFn = createServerFn({ method: "POST" })
  .validator(validate(idSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).cancelCutoffChange(data.id, actor)));

export const addHolidayFn = createServerFn({ method: "POST" })
  .validator(validate(holidaySchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).addHoliday(data, actor, (id) => orders(actor.organizationId).closeDay(data.date, id, actor))));

export const removeHolidayFn = createServerFn({ method: "POST" })
  .validator(validate(idSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).removeHoliday(data.id, () => orders(actor.organizationId).reopenDay(data.id, actor))));

export const supportHoursFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => {
    const s = svc(actor.organizationId);
    const [hours, general] = await Promise.all([s.supportHours(), s.general()]);
    return { hours, timeZone: general.timeZone, canUpdate: actor.permissions.includes("settings:update") };
  }),
);

export const saveSupportHoursFn = createServerFn({ method: "POST" })
  .validator(validate(supportHoursSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), async (actor) => (await svc(actor.organizationId).saveSupportHours(data, actor), { ok: true as const })));
