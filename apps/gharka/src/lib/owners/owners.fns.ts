import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { createLeadSourceService } from "../lead-sources/service";
import { validate } from "../schemas";
import { saveRuleSchema, scopeIdSchema } from "./schemas";
import { createOwnerService } from "./service";

const svc = (org: string) => createOwnerService(depsFor(env).db, org);

export const ownerRulesFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => {
    const o = svc(actor.organizationId);
    const [rules, staff, sources] = await Promise.all([o.rules(), o.staff(), createLeadSourceService(depsFor(env).db, actor.organizationId).list()]);
    return { rules, staff, sources, canUpdate: actor.permissions.includes("settings:update") };
  }),
);

export const saveRuleFn = createServerFn({ method: "POST" })
  .validator(validate(saveRuleSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).save(data, actor)));

export const removeRuleFn = createServerFn({ method: "POST" })
  .validator(validate(scopeIdSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).remove(data.scope)));
