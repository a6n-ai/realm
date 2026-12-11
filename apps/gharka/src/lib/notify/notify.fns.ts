import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { depsFor } from "../deps";
import { read } from "../guarded.fns";
import { validate } from "../schemas";
import { listEmails } from "./log";

const emailListSchema = z.object({ q: z.string().max(100).optional(), page: z.number().int().min(1).max(1000) });

export const emailsFn = createServerFn({ method: "GET" })
  .validator(validate(emailListSchema))
  .handler(({ data }) =>
    read("notification:read", async (actor) => ({ ...(await listEmails(depsFor(env).db, actor.organizationId, data)), page: data.page })),
  );
