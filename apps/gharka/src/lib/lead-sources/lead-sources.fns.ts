import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { saveSourceSchema } from "./schemas";
import { createLeadSourceService } from "./service";

const svc = (org: string) => createLeadSourceService(depsFor(env).db, org);

export const leadSourcesFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => ({ sources: await svc(actor.organizationId).list(), canUpdate: actor.permissions.includes("settings:update") })),
);

export const saveSourceFn = createServerFn({ method: "POST" })
  .validator(validate(saveSourceSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).save(data, actor)));
