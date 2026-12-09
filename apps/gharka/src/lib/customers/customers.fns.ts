import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { createLeadSourceService } from "../lead-sources/service";
import { validate } from "../schemas";
import { addAddressSchema, createCustomerSchema, customerIdSchema, listSchema, updateCustomerSchema } from "./schemas";
import { createCustomerService } from "./service";

const svc = (organizationId: string) => createCustomerService(depsFor(env).db, organizationId);
const sourcesFor = (organizationId: string) => createLeadSourceService(depsFor(env).db, organizationId).list();

export const customersFn = createServerFn({ method: "GET" })
  .validator(validate(listSchema))
  .handler(({ data }) =>
    read("customer:read", async (actor) => {
      const c = svc(actor.organizationId);
      const [list, stats, sources] = await Promise.all([c.list(data), c.stats(Date.now()), sourcesFor(actor.organizationId)]);
      return { ...list, stats, sources, page: data.page, canCreate: actor.permissions.includes("customer:create") };
    }),
  );

export const customerFn = createServerFn({ method: "GET" })
  .validator(validate(customerIdSchema))
  .handler(({ data }) =>
    read("customer:read", async (actor) => ({
      customer: await svc(actor.organizationId).get(data.id),
      sources: await sourcesFor(actor.organizationId),
      canEdit: actor.permissions.includes("customer:update"),
    })),
  );

export const createCustomerFn = createServerFn({ method: "POST" })
  .validator(validate(createCustomerSchema))
  .handler(({ data }) => refusing(WRITE("customer:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const updateCustomerFn = createServerFn({ method: "POST" })
  .validator(validate(updateCustomerSchema))
  .handler(({ data }) => refusing(WRITE("customer:update"), (actor) => svc(actor.organizationId).update(data, actor)));

export const addAddressFn = createServerFn({ method: "POST" })
  .validator(validate(addAddressSchema))
  .handler(({ data }) => refusing(WRITE("customer:update"), (actor) => svc(actor.organizationId).addAddress(data, actor)));
