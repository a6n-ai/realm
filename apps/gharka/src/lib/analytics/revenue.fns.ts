import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { readTab } from "./guard.fns";
import { revenueReport } from "./revenue";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const revenueAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("revenue", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      return { from: scope.from, to: scope.to, today: scope.today, ...(await revenueReport(db, org, scope, { names: actor.permissions.includes("order:read") && actor.permissions.includes("customer:read") })) };
    }),
  );
