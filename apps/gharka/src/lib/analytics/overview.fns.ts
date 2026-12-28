import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { readTab } from "./guard.fns";
import { overviewReport } from "./overview";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const overviewAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("overview", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      return { from: scope.from, to: scope.to, today: scope.today, ...(await overviewReport(db, org, scope)) };
    }),
  );
