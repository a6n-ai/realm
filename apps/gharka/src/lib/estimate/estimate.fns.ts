import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { createEstimateLink } from "./link";
import { estimateLinkSchema } from "./schemas";

export const createEstimateLinkFn = createServerFn({ method: "POST" })
  .validator(validate(estimateLinkSchema))
  .handler(({ data }) =>
    refusing(WRITE("order:create"), async (actor) => {
      const { db } = depsFor(env);
      // Stored under the kitchen whose catalogue the price and /plan come from.
      const code = await createEstimateLink(db, (await siteOrgId(db)) ?? actor.organizationId, data, actor);
      return `${env.PUBLIC_URL.replace(/\/$/, "")}/q/${code}`;
    }),
  );
