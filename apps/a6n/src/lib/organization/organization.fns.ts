import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { readAny, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { detailsInputSchema } from "./schemas";
import { readDetails, saveDetails } from "./service";

// Every member sees the Details page; only organization:update may change it.
export const readDetailsFn = createServerFn({ method: "GET" }).handler(() =>
  readAny((actor) => readDetails(depsFor(env).db, actor.organizationId)),
);

export const saveDetailsFn = createServerFn({ method: "POST" })
  .validator(validate(detailsInputSchema))
  .handler(({ data }) => refusing(WRITE("organization:update"), (actor) => saveDetails(depsFor(env).db, actor, data)));
