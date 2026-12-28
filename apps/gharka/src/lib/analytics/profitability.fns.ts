import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { readTab } from "./guard.fns";
import { profitabilityReport, saveMonthlyCosts } from "./profitability";
import { monthlyCostsSchema } from "./profitability-schemas";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const profitabilityAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("profitability", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      const can = (p: (typeof actor.permissions)[number]) => actor.permissions.includes(p);
      return {
        from: scope.from,
        to: scope.to,
        today: scope.today,
        filtered: !!(scope.plan || scope.size || scope.area),
        canEdit: can("settings:update"),
        canOpenOrders: can("order:read"),
        ...(await profitabilityReport(db, org, scope, { names: can("customer:read") })),
      };
    }),
  );

export const saveMonthlyCostsFn = createServerFn({ method: "POST" })
  .validator(validate(monthlyCostsSchema))
  .handler(({ data }) =>
    refusing(WRITE("settings:update"), async (actor) => {
      await saveMonthlyCosts(depsFor(env).db, actor.organizationId, data, actor);
      return { ok: true as const };
    }),
  );
