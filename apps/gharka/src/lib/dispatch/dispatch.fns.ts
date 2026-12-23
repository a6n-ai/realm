import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read } from "../guarded.fns";
import { dayListSchema } from "../menu/schemas";
import { validate } from "../schemas";
import { createDispatchService, withoutCustomers } from "./service";

export const routesDayFn = createServerFn({ method: "GET" })
  .validator(validate(dayListSchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => {
      const day = await createDispatchService(depsFor(env).db, actor.organizationId).day(data.date);
      return actor.permissions.includes("customer:read") ? day : withoutCustomers(day);
    }),
  );
