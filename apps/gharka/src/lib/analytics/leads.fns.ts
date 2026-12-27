import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { readTab } from "./guard.fns";
import { leadsReport } from "./leads";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const leadsAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) => readTab("leads", (db, org) => leadsReport(db, org, parseScope(data, Date.now()))));
