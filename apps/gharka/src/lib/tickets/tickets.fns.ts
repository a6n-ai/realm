import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { createTicketCategoryService, offered } from "./categories";
import { createTicketSchema, saveTicketCategorySchema, messageSchema, ticketIdSchema, ticketListSchema, updateTicketSchema } from "./schemas";
import { createTicketService } from "./service";

const svc = (organizationId: string) => createTicketService(depsFor(env).db, organizationId);
const cats = (organizationId: string) => createTicketCategoryService(depsFor(env).db, organizationId);

export const ticketsFn = createServerFn({ method: "GET" })
  .validator(validate(ticketListSchema))
  .handler(({ data }) =>
    read("ticket:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [list, counts, categories] = await Promise.all([s.list(data), s.counts(), cats(actor.organizationId).list()]);
      return { ...list, counts, categories, canCreate: actor.permissions.includes("ticket:create") };
    }),
  );

export const ticketFn = createServerFn({ method: "GET" })
  .validator(validate(ticketIdSchema))
  .handler(({ data }) =>
    read("ticket:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [ticket, staff, categories] = await Promise.all([s.get(data.id, actor.permissions), s.staff(), cats(actor.organizationId).list()]);
      return { ticket, staff, categories, canUpdate: actor.permissions.includes("ticket:update") };
    }),
  );

export const newTicketDataFn = createServerFn({ method: "GET" }).handler(() =>
  read("ticket:create", async (actor) => {
    const [form, categories] = await Promise.all([svc(actor.organizationId).formData(actor.permissions), cats(actor.organizationId).list()]);
    return form ? { ...form, categories: offered(categories) } : form;
  }),
);

export const createTicketFn = createServerFn({ method: "POST" })
  .validator(validate(createTicketSchema))
  .handler(({ data }) => refusing(WRITE("ticket:create"), (actor) => svc(actor.organizationId).create(data, actor)));

export const addMessageFn = createServerFn({ method: "POST" })
  .validator(validate(messageSchema))
  .handler(({ data }) => refusing(WRITE("ticket:update"), (actor) => svc(actor.organizationId).addMessage(data, actor)));

export const updateTicketFn = createServerFn({ method: "POST" })
  .validator(validate(updateTicketSchema))
  .handler(({ data }) => refusing(WRITE("ticket:update"), (actor) => svc(actor.organizationId).update(data, actor)));

// Settings > Support: the categories and subcategories tickets are filed under.
export const ticketCategoriesFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => ({ categories: await cats(actor.organizationId).list(), canUpdate: actor.permissions.includes("settings:update") })),
);

export const saveTicketCategoryFn = createServerFn({ method: "POST" })
  .validator(validate(saveTicketCategorySchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => cats(actor.organizationId).save(data, actor)));
