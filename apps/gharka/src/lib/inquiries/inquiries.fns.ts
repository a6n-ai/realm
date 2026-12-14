import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { createKitchenService } from "../kitchen/service";
import { createLeadSourceService } from "../lead-sources/service";
import { validate } from "../schemas";
import { createInquirySchema, inquiryIdSchema, inquiryListSchema, noteSchema, stageSchema, updateInquirySchema } from "./schemas";
import { createInquiryService, type InquiryResult } from "./service";

const svc = (organizationId: string) => createInquiryService(depsFor(env).db, organizationId);
const sourcesFor = (organizationId: string) => createLeadSourceService(depsFor(env).db, organizationId).list();

export const inquiriesFn = createServerFn({ method: "GET" })
  .validator(validate(inquiryListSchema))
  .handler(({ data }) =>
    read("inquiry:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [list, counts, plans, sources] = await Promise.all([s.list(data), s.counts(), createKitchenService(depsFor(env).db, actor.organizationId).plans(), sourcesFor(actor.organizationId)]);
      return { ...list, counts, sources, now: Date.now(), plans: plans.map((p) => ({ key: p.key, name: p.name, sizes: p.sizes })), canCreate: actor.permissions.includes("inquiry:create") };
    }),
  );

export const inquiryFn = createServerFn({ method: "GET" })
  .validator(validate(inquiryIdSchema))
  .handler(({ data }) =>
    read("inquiry:read", async (actor) => {
      const [inquiry, plans, sources] = await Promise.all([svc(actor.organizationId).get(data.id), createKitchenService(depsFor(env).db, actor.organizationId).plans(), sourcesFor(actor.organizationId)]);
      return {
        inquiry,
        sources,
        now: Date.now(),
        plans: plans.map((p) => ({ key: p.key, name: p.name, sizes: p.sizes })),
        canUpdate: actor.permissions.includes("inquiry:update"),
        // Converting creates a customer and an order.
        canConvert: actor.permissions.includes("inquiry:update") && actor.permissions.includes("customer:create") && actor.permissions.includes("order:create"),
      };
    }),
  );

export const createInquiryFn = createServerFn({ method: "POST" })
  .validator(validate(createInquirySchema))
  .handler(({ data }) => refusing(WRITE("inquiry:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const updateInquiryFn = createServerFn({ method: "POST" })
  .validator(validate(updateInquirySchema))
  .handler(({ data }) => refusing(WRITE("inquiry:update"), (actor) => svc(actor.organizationId).update(data, actor)));

export const setStageFn = createServerFn({ method: "POST" })
  .validator(validate(stageSchema))
  .handler(({ data }) => refusing(WRITE("inquiry:update"), (actor) => svc(actor.organizationId).setStage(data, actor)));

export const addNoteFn = createServerFn({ method: "POST" })
  .validator(validate(noteSchema))
  .handler(({ data }) => refusing(WRITE("inquiry:update"), (actor) => svc(actor.organizationId).addNote(data, actor)));

export const inquiryCustomerFn = createServerFn({ method: "POST" })
  .validator(validate(inquiryIdSchema))
  .handler(({ data }) =>
    refusing(WRITE("inquiry:update"), async (actor): Promise<InquiryResult | { ok: false; code: "forbidden" }> => {
      // Making the customer needs that permission too.
      if (!actor.permissions.includes("customer:create")) return { ok: false, code: "forbidden" };
      return svc(actor.organizationId).customerFor(data.id, actor);
    }),
  );
