import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { readAny } from "../guarded.fns";
import { createOverviewService } from "./service";

export const overviewFn = createServerFn({ method: "GET" }).handler(() =>
  readAny((actor) => createOverviewService(depsFor(env).db, actor.organizationId).glance(actor.permissions)),
);
