import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { operationsReport } from "./operations";
import { readTab } from "./guard.fns";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const operationsAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("operations", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      return { from: scope.from, to: scope.to, today: scope.today, ...(await operationsReport(db, org, scope, actor.permissions)) };
    }),
  );
