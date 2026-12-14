import { createServerFn } from "@tanstack/react-start";
import { env, waitUntil } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { writeWithUploads } from "./attachments";
import { MESSAGE_CHANGE, publishIf } from "./publish";
import { createTicketSchema, messageSchema, ticketFormSchema, ticketIdSchema, ticketListSchema, updateTicketSchema } from "./schemas";
import { createTicketService } from "./service";

const svc = (organizationId: string, db = depsFor(env).db) => createTicketService(db, organizationId);

export const ticketsFn = createServerFn({ method: "GET" })
  .validator(validate(ticketListSchema))
  .handler(({ data }) =>
    read("ticket:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [list, counts] = await Promise.all([s.list(data), s.counts()]);
      return { ...list, counts, canCreate: actor.permissions.includes("ticket:create"), channel: `tickets:${actor.organizationId}` };
    }),
  );

export const ticketFn = createServerFn({ method: "GET" })
  .validator(validate(ticketIdSchema))
  .handler(({ data }) =>
    read("ticket:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [ticket, staff] = await Promise.all([s.get(data.id, actor.permissions), s.staff()]);
      return { ticket, staff, canUpdate: actor.permissions.includes("ticket:update") };
    }),
  );

export const newTicketDataFn = createServerFn({ method: "GET" }).handler(() => read("ticket:create", (actor) => svc(actor.organizationId).formData(actor.permissions)));

export const createTicketFn = createServerFn({ method: "POST" })
  .validator(validate(createTicketSchema))
  .handler(({ data }) =>
    refusing(WRITE("ticket:create"), async (actor) => {
      const { db } = depsFor(env);
      return publishIf(env, db, waitUntil, await svc(actor.organizationId, db).create(data, actor), "customer_said", null);
    }),
  );

export const addMessageFn = createServerFn({ method: "POST" })
  .validator(validate(messageSchema))
  .handler(({ data }) =>
    refusing(WRITE("ticket:update"), async (actor) => {
      const { db } = depsFor(env);
      return publishIf(env, db, waitUntil, await svc(actor.organizationId, db).addMessage(data, actor), MESSAGE_CHANGE[data.kind], data.id);
    }),
  );

export const addMessageFormFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => data)
  .handler(({ data }) =>
    refusing(WRITE("ticket:update"), async (actor) => {
      const parsed = ticketFormSchema.safeParse(data);
      if (!parsed.data?.id || !parsed.data.kind) return { ok: false as const, code: "invalid" as const };
      const { id, kind, body } = parsed.data;
      const { db } = depsFor(env);
      const res = await writeWithUploads(env.FILES, id, data, body, (extra) => svc(actor.organizationId, db).addMessage({ id, kind, body }, actor, extra));
      return publishIf(env, db, waitUntil, res, MESSAGE_CHANGE[kind], id);
    }),
  );

export const updateTicketFn = createServerFn({ method: "POST" })
  .validator(validate(updateTicketSchema))
  .handler(({ data }) =>
    refusing(WRITE("ticket:update"), async (actor) => {
      const { db } = depsFor(env);
      return publishIf(env, db, waitUntil, await svc(actor.organizationId, db).update(data, actor), data.status ? "status" : "meta", data.id);
    }),
  );
