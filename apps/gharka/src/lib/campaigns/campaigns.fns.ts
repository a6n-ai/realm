import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import type { Actor } from "../auth/actor";
import type { Permission } from "../auth/permissions";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { campaignClient } from "./relay";
import { campaignEditorSchema, campaignIdSchema, campaignListSchema, createCampaignSchema, runCampaignSchema, updateCampaignSchema } from "./schemas";
import { createCampaignService } from "./service";

const NOT_SET_UP = { ok: false as const, message: "Campaigns are not set up for this kitchen yet." };

// Every call asks Relay for the key first, so a kitchen without one gets "not set up" on reads and a refusal on writes.
const reading = <T>(permission: Permission, fn: (svc: ReturnType<typeof createCampaignService>, actor: Actor) => Promise<T>) =>
  read(permission, async (actor) => {
    const client = await campaignClient(env);
    if (!client) return { setUp: false as const };
    return { setUp: true as const, ...(await fn(createCampaignService(client), actor)) };
  });

const writing = <T>(permission: Permission, fn: (svc: ReturnType<typeof createCampaignService>) => Promise<T>) =>
  refusing(WRITE(permission), async (): Promise<T | typeof NOT_SET_UP> => {
    const client = await campaignClient(env);
    return client ? fn(createCampaignService(client)) : NOT_SET_UP;
  });

export const campaignsFn = createServerFn({ method: "GET" })
  .validator(validate(campaignListSchema))
  .handler(({ data }) =>
    reading("notification:read", async (svc, actor) => ({
      ...(await svc.list(data, data.cursor)),
      canWrite: actor.permissions.includes("notification:write"),
    })),
  );

export const campaignFn = createServerFn({ method: "GET" })
  .validator(validate(campaignIdSchema))
  .handler(({ data }) =>
    reading("notification:read", async (svc, actor) => ({
      page: await svc.page(data.id),
      canWrite: actor.permissions.includes("notification:write"),
      canSend: actor.permissions.includes("notification:send"),
    })),
  );

export const campaignEditorFn = createServerFn({ method: "GET" })
  .validator(validate(campaignEditorSchema))
  .handler(({ data }) => reading("notification:write", (svc) => svc.editor(data.id)));

export const createCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(createCampaignSchema))
  .handler(({ data }) => writing("notification:write", (svc) => svc.create(data.name)));

export const updateCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(updateCampaignSchema))
  .handler(({ data }) => writing("notification:write", (svc) => svc.update(data.id, data.patch)));

export const runCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(runCampaignSchema))
  .handler(({ data }) => writing("notification:send", (svc) => svc.run(data.id, data.run)));
