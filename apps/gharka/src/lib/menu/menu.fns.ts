import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { addItemSchema, calendarSchema, categorySchema, dayListSchema, itemSchema, planKeySchema, replaceItemSchema, weekSchema, weekStartSchema } from "./schemas";
import { createMenuService, withoutNames } from "./service";

const svc = (organizationId: string) => createMenuService(depsFor(env).db, organizationId);

export const menuWeekFn = createServerFn({ method: "GET" })
  .validator(validate(weekSchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => ({ week: await svc(actor.organizationId).week(data.weekStart), canEdit: actor.permissions.includes("kitchen:update") })),
  );

export const menuCalendarFn = createServerFn({ method: "GET" })
  .validator(validate(calendarSchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => {
      const menu = svc(actor.organizationId);
      const [calendar, strip] = await Promise.all([menu.calendar(data.from), menu.weekStatuses()]);
      return { calendar, strip, canEdit: actor.permissions.includes("kitchen:update") };
    }),
  );

export const menuDishesFn = createServerFn({ method: "GET" })
  .validator(validate(categorySchema))
  .handler(({ data }) => read("kitchen:read", async (actor) => svc(actor.organizationId).dishes(data.category)));

export const dayListFn = createServerFn({ method: "GET" })
  .validator(validate(dayListSchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => {
      const list = await svc(actor.organizationId).dayList(data.date);
      return actor.permissions.includes("kitchen:labels") ? list : withoutNames(list);
    }),
  );

export const fillWeekFn = createServerFn({ method: "POST" })
  .validator(validate(weekStartSchema))
  .handler(({ data }) =>
    refusing(WRITE("kitchen:update"), async (actor) => {
      const menu = svc(actor.organizationId);
      const res = await menu.fill(data.weekStart, actor);
      if (res.ok) await menu.fillGaps(data.weekStart, actor);
      return res;
    }),
  );

export const fillGapsFn = createServerFn({ method: "POST" })
  .validator(validate(weekStartSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).fillGaps(data.weekStart, actor)));

export const fillPlanWeekFn = createServerFn({ method: "POST" })
  .validator(validate(planKeySchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).fillPlanWeek(data.planKey, actor)));

export const releaseWeekFn = createServerFn({ method: "POST" })
  .validator(validate(weekStartSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).release(data.weekStart, actor)));

export const addMenuItemFn = createServerFn({ method: "POST" })
  .validator(validate(addItemSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).addItem(data, actor)));

export const removeMenuItemFn = createServerFn({ method: "POST" })
  .validator(validate(itemSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).removeItem(data.id, actor)));

export const replaceMenuItemFn = createServerFn({ method: "POST" })
  .validator(validate(replaceItemSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).replaceItem(data.id, data.dishId, actor)));

export const setDefaultMenuItemFn = createServerFn({ method: "POST" })
  .validator(validate(itemSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).setDefault(data.id, actor)));
