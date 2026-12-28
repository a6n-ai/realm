import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { complaintsReport } from "./complaints";
import { readTab } from "./guard.fns";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const complaintsAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) =>
    readTab("complaints", async (db, org, actor) => {
      const scope = parseScope(data, Date.now(), actor.permissions);
      return { from: scope.from, to: scope.to, today: scope.today, ...(await complaintsReport(db, org, scope, actor.permissions, Date.now())) };
    }),
  );
