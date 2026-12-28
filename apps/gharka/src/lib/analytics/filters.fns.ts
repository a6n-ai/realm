import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { depsFor } from "../deps";
import { readAny } from "../guarded.fns";
import { createTicketCategoryService } from "../tickets/categories";
import { validate } from "../schemas";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";
import { allowedTabs } from "./tabs";

/** The tabs the viewer may open and the choices for the filter bar. */
export const analyticsShellFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readAny(async (actor) => {
      const tabs = allowedTabs(actor.permissions);
      if (!tabs.length) return null;
      const { db } = depsFor(env);
      const org = actor.organizationId;
      const scope = parseScope(data, Date.now(), actor.permissions);
      // Areas come from customers' addresses, so only for a viewer who may see those.
      const [plans, sizes, areas, categories] = await Promise.all([
        db.all<{ value: string; label: string }>(sql`SELECT key AS value, name AS label FROM plans WHERE organization_id = ${org} ORDER BY sort_order, name`),
        db.all<{ value: string; label: string }>(sql`SELECT key AS value, name AS label FROM portion_sizes WHERE organization_id = ${org} ORDER BY sort_order, name`),
        actor.permissions.includes("customer:read")
          ? db.all<{ value: string; label: string }>(sql`SELECT emirate || '|' || lower(trim(area)) AS value, min(trim(area)) || ', ' || emirate AS label
              FROM customer_addresses WHERE organization_id = ${org} GROUP BY emirate, lower(trim(area)) ORDER BY label`)
          : Promise.resolve([]),
        // The kitchen's own ticket categories, which the Complaints charts also use.
        tabs.includes("complaints") ? createTicketCategoryService(db, org).list() : Promise.resolve([]),
      ]);
      return { tabs, from: scope.from, to: scope.to, plans, sizes, areas, categories };
    }),
  );
