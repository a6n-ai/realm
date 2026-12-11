import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { createTicketSchema, messageSchema, ticketIdSchema, ticketListSchema, updateTicketSchema } from "./schemas";
import { createTicketService } from "./service";

const svc = (organizationId: string) => createTicketService(depsFor(env).db, organizationId);

export const ticketsFn = createServerFn({ method: "GET" })
  .validator(validate(ticketListSchema))
  .handler(({ data }) =>
    read("ticket:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [list, counts] = await Promise.all([s.list(data), s.counts()]);
      return { ...list, counts, page: data.page, canCreate: actor.permissions.includes("ticket:create") };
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
  .handler(({ data }) => refusing(WRITE("ticket:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const addMessageFn = createServerFn({ method: "POST" })
  .validator(validate(messageSchema))
  .handler(({ data }) => refusing(WRITE("ticket:update"), (actor) => svc(actor.organizationId).addMessage(data, actor)));

export const updateTicketFn = createServerFn({ method: "POST" })
  .validator(validate(updateTicketSchema))
  .handler(({ data }) => refusing(WRITE("ticket:update"), (actor) => svc(actor.organizationId).update(data, actor)));
