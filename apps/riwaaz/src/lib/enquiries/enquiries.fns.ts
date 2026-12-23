import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { open, read, refusing, WRITE } from "../guarded.fns";
import { createLeadSourceService } from "../lead-sources/service";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { assignSchema, createEnquirySchema, enquiryIdSchema, enquiryInput, enquiryListSchema, noteSchema, stageSchema, updateEnquirySchema } from "./schemas";
import { createEnquiryService } from "./service";

const svc = (organizationId: string) => createEnquiryService(depsFor(env).db, organizationId);
const sourcesFor = (organizationId: string) => createLeadSourceService(depsFor(env).db, organizationId).list();

// Public. The honeypot answers like a success so a bot learns nothing.
export const submitEnquiryFn = createServerFn({ method: "POST" })
  .validator(validate(enquiryInput))
  .handler(({ data }) =>
    open(async () => {
      if (data.website) return { ok: true as const };
      const org = await siteOrgId(depsFor(env).db);
      if (!org) throw new Error("shop is not set up");
      await svc(org).submit(data);
      return { ok: true as const };
    }),
  );

export const enquiriesFn = createServerFn({ method: "GET" })
  .validator(validate(enquiryListSchema))
  .handler(({ data }) =>
    read("enquiry:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [list, counts, sources] = await Promise.all([s.list(data), s.counts(), sourcesFor(actor.organizationId)]);
      return { ...list, counts, sources, now: Date.now(), canCreate: actor.permissions.includes("enquiry:create") };
    }),
  );

export const enquiryFn = createServerFn({ method: "GET" })
  .validator(validate(enquiryIdSchema))
  .handler(({ data }) =>
    read("enquiry:read", async (actor) => {
      const s = svc(actor.organizationId);
      const canUpdate = actor.permissions.includes("enquiry:update");
      const [enquiry, sources, staff] = await Promise.all([s.get(data.id), sourcesFor(actor.organizationId), canUpdate ? s.staff() : []]);
      return { enquiry, sources, staff, now: Date.now(), canUpdate };
    }),
  );

export const createEnquiryFn = createServerFn({ method: "POST" })
  .validator(validate(createEnquirySchema))
  .handler(({ data }) => refusing(WRITE("enquiry:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const updateEnquiryFn = createServerFn({ method: "POST" })
  .validator(validate(updateEnquirySchema))
  .handler(({ data }) => refusing(WRITE("enquiry:update"), (actor) => svc(actor.organizationId).update(data, actor)));

export const setStageFn = createServerFn({ method: "POST" })
  .validator(validate(stageSchema))
  .handler(({ data }) => refusing(WRITE("enquiry:update"), (actor) => svc(actor.organizationId).setStage(data, actor)));

export const addNoteFn = createServerFn({ method: "POST" })
  .validator(validate(noteSchema))
  .handler(({ data }) => refusing(WRITE("enquiry:update"), (actor) => svc(actor.organizationId).addNote(data, actor)));

export const assignEnquiryFn = createServerFn({ method: "POST" })
  .validator(validate(assignSchema))
  .handler(({ data }) => refusing(WRITE("enquiry:update"), (actor) => svc(actor.organizationId).assign(data, actor)));
