import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { draftIdSchema, draftListSchema } from "./schemas";
import { createDraftService } from "./service";

const svc = (organizationId: string) => createDraftService(depsFor(env).db, organizationId);

export const unfinishedFn = createServerFn({ method: "GET" })
  .validator(validate(draftListSchema))
  .handler(({ data }) =>
    read("order:read", async (actor) => ({
      ...(await svc(actor.organizationId).list(data, actor.permissions)),
      canEstimate: actor.permissions.includes("order:create"),
      canDismiss: actor.permissions.includes("order:update"),
    })),
  );

export const dismissDraftFn = createServerFn({ method: "POST" })
  .validator(validate(draftIdSchema))
  .handler(({ data }) => refusing(WRITE("order:update"), async (actor) => ({ ok: await svc(actor.organizationId).dismiss(data.id) })));
