import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { createPortionSizeSchema, deletePortionSizeSchema, updatePortionSizeSchema } from "./schemas";
import { createPortionSizeService } from "./service";

const svc = (organizationId: string) => createPortionSizeService(depsFor(env).db, organizationId);

export const portionSizesFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => ({ sizes: await svc(actor.organizationId).list(), canEdit: actor.permissions.includes("kitchen:update") })),
);

export const createPortionSizeFn = createServerFn({ method: "POST" })
  .validator(validate(createPortionSizeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).create(data, actor)));

export const updatePortionSizeFn = createServerFn({ method: "POST" })
  .validator(validate(updatePortionSizeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).update(data, actor)));

export const deletePortionSizeFn = createServerFn({ method: "POST" })
  .validator(validate(deletePortionSizeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).remove(data.id, actor)));
