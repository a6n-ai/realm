import { createServerFn } from "@tanstack/react-start";
import { validate } from "../schemas";
import { readTab } from "./guard.fns";
import { productsReport } from "./products";
import { analyticsSearchSchema } from "./schemas";
import { parseScope } from "./scope";

export const productsAnalyticsFn = createServerFn({ method: "GET" })
  .validator(validate(analyticsSearchSchema))
  .handler(({ data }) => readTab("products", (db, org, actor) => productsReport(db, org, parseScope(data, Date.now(), actor.permissions), actor.permissions.includes("payment:read"))));
