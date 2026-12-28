import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { customersReport } from "./customers";
import { readTab } from "./guard.fns";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const customersAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("customers", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      return { from: scope.from, to: scope.to, today: scope.today, ...(await customersReport(db, org, scope)) };
    }),
  );
