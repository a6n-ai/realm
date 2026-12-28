import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { employeesReport } from "./employees";
import { readTab } from "./guard.fns";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const employeesAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("employees", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      return { from: scope.from, to: scope.to, today: scope.today, ...(await employeesReport(db, org, scope, actor.permissions)) };
    }),
  );
