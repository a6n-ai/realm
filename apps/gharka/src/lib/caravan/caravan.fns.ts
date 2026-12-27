import { ValidationError } from "@foundry/commons";
import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { createDispatchService } from "../dispatch/service";
import { read, refusing, WRITE } from "../guarded.fns";
import { dayListSchema } from "../menu/schemas";
import { validate } from "../schemas";
import { caravanFor } from "./connection";
import { dayMap, sendDay } from "./day-map";
import { connectCaravanSchema, sendDaySchema } from "./schemas";

const caravan = (org: string) => caravanFor(env, depsFor(env).db, org);
const dayOf = (org: string, date?: string) => createDispatchService(depsFor(env).db, org).day(date);

// customer:read, not Routes' kitchen:read: a pin on a building is an address.
export const dayMapFn = createServerFn({ method: "GET" })
  .validator(validate(dayListSchema))
  .handler(({ data }) =>
    read("customer:read", async ({ organizationId: org, permissions }) => {
      const [day, client] = await Promise.all([dayOf(org, data.date), caravan(org).then((c) => c.client())]);
      return { ...(await dayMap(day, client)), canSend: permissions.includes("order:update"), canConnect: permissions.includes("settings:update") };
    }),
  );

export const sendDayFn = createServerFn({ method: "POST" })
  .validator(validate(sendDaySchema))
  .handler(({ data }) =>
    refusing(WRITE("order:update"), async ({ organizationId: org }) => {
      const [day, client] = await Promise.all([dayOf(org, data.date), caravan(org).then((c) => c.client())]);
      return sendDay(day, client);
    }),
  );

// ---- Settings → Integrations → Caravan

export const caravanSettingsFn = createServerFn({ method: "GET" }).handler(() => read("settings:update", async (actor) => (await caravan(actor.organizationId)).status()));

export const connectCaravanFn = createServerFn({ method: "POST" })
  .validator(validate(connectCaravanSchema))
  .handler(({ data }) =>
    refusing(WRITE("settings:update"), async (actor) => {
      try {
        await (await caravan(actor.organizationId)).connect(data.apiKey);
        return { ok: true as const };
      } catch (err) {
        if (err instanceof ValidationError) return { ok: false as const, code: "caravan", message: err.message };
        throw err;
      }
    }),
  );

export const disconnectCaravanFn = createServerFn({ method: "POST" }).handler(() =>
  refusing(WRITE("settings:update"), async (actor) => {
    await (await caravan(actor.organizationId)).disconnect();
    return { ok: true as const };
  }),
);
