import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { db } from "@/db/d1/client";
import { countAudience as countAudienceD1 } from "@/lib/relay/audience.d1";
import { audienceOptions as audienceOptionsD1 } from "@/lib/relay/audience-options.d1";
import { campaignBrand as campaignBrandD1 } from "@/lib/relay/campaign-brand.d1";
import { campaignPage } from "@/lib/relay/campaign-page";
import { relayFailure } from "@/lib/relay/campaign-errors";
import { campaignFilter } from "@/lib/relay/campaign-list";
import { relayRpc } from "@/lib/relay/client";
import { RUN_PERMISSION } from "@/lib/relay/run-permission";
import { campaignsMode } from "@/lib/relay/embed-mode";
import { cfEnv } from "@/lib/runtime/cf-env";
import { guard } from "./guarded";

export type Brand = "tiffin" | "health";

/**
 * One page of the brand's Relay campaigns, read through the RELAY service binding: no token, no browser call to Relay.
 * `q` and `status` are the list's query string; a bad value is dropped, not refused.
 */
export const loadRelayCampaigns = createServerFn({ method: "GET" })
  .validator((raw: unknown) =>
    z.object({ site: z.string().optional(), q: z.string().optional(), status: z.string().optional(), cursor: z.string().optional() }).parse(raw ?? {}),
  )
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay) throw new Error("campaigns are not on Relay for this brand");
    return relayRpc(mode.brand).listCampaigns(data.cursor, campaignFilter(data));
  });

/** The list route's one call: permission, brand and the first page together, so opening it is one round trip, not three. */
export const loadRelayCampaignsPage = createServerFn({ method: "GET" })
  .validator((raw: unknown) =>
    z.object({ site: z.string().optional(), q: z.string().optional(), status: z.string().optional(), legacy: z.boolean().optional() }).parse(raw ?? {}),
  )
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay || data.legacy) return { mode, list: null };
    return { mode, list: await relayRpc(mode.brand).listCampaigns(undefined, campaignFilter(data)) };
  });

/** One campaign's page in one call: the old-engine check, Relay's campaign and its counters run together. */
export const loadRelayCampaignPage = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ site: z.string().optional(), id: z.string().min(1) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const mode = campaignsMode(data.site, cfEnv());
    return campaignPage(data.id, mode, { relay: () => relayRpc(mode.brand), isOld: async (id) => (await campaignBrandD1(db, id)) !== null });
  });

/** The editor's data: the brand's Relay lists, TiffinGrab's own audiences, and the campaign when editing one. */
export const loadRelayCampaignEditor = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ site: z.string().optional(), id: z.string().optional() }).parse(raw ?? {}))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay) return { mode, campaign: null, lists: [], audiences: { lists: [], groups: [] }, senders: [], footer: undefined, missing: false };
    const relay = relayRpc(mode.brand);
    const [lists, audiences, senders, footer, campaign] = await Promise.all([
      relay.listSegments(),
      audienceOptionsD1(db),
      // Without them the editor asks for the address, which still works.
      relay.campaignSenders().catch(() => [] as string[]),
      relay.campaignFooter().catch(() => undefined),
      data.id
        ? relay.getCampaign(data.id).catch((e: unknown) => {
            if (e instanceof Error && e.message === "not found") return null;
            throw e;
          })
        : null,
    ]);
    return { mode, campaign, lists, audiences, senders, footer, missing: Boolean(data.id) && campaign === null };
  });

/** How many people the audience step's choice reaches. */
export const countRelayAudience = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ value: z.string().max(1000) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return countAudienceD1(db, data.value);
  });

/** A refusal is a value: a thrown error loses its message crossing the server function boundary. */
const refused = (e: unknown) => ({ ok: false as const, message: relayFailure(e) });

const draftFields = {
  name: z.string().trim().min(1).max(200).optional(),
  fromEmail: z.string().trim().max(320).nullable().optional(),
  subject: z.string().max(1000).optional(),
  html: z.string().max(2_000_000).optional(),
  text: z.string().max(2_000_000).optional(),
  audienceKind: z.enum(["lists", "hook"]).optional(),
  audienceQuery: z.string().max(1000).nullable().optional(),
};

export const createRelayCampaign = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ site: z.string().optional(), name: z.string().trim().min(1).max(200) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["write"] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay) return refused(new Error("not found"));
    try {
      return { ok: true as const, id: (await relayRpc(mode.brand).createCampaign({ name: data.name })).id };
    } catch (e) {
      return refused(e);
    }
  });

export const updateRelayCampaign = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ site: z.string().optional(), id: z.string().min(1), patch: z.object(draftFields) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["write"] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay) return refused(new Error("not found"));
    try {
      await relayRpc(mode.brand).updateCampaign(data.id, data.patch);
      return { ok: true as const };
    } catch (e) {
      return refused(e);
    }
  });

/** Schedule, pause, resume or cancel: Relay checks the campaign's state and answers a stale button with its own refusal. */
export const runRelayCampaign = createServerFn({ method: "POST" })
  .validator((raw: unknown) =>
    z
      .object({
        site: z.string().optional(),
        id: z.string().min(1),
        run: z.discriminatedUnion("kind", [z.object({ kind: z.literal("schedule"), at: z.number().int() }), z.object({ kind: z.literal("pause") }), z.object({ kind: z.literal("resume") }), z.object({ kind: z.literal("cancel") })]),
      })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    await guard({ notification: [...RUN_PERMISSION.notification] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay) return refused(new Error("not found"));
    const relay = relayRpc(mode.brand);
    try {
      const { run, id } = data;
      if (run.kind === "schedule") await relay.scheduleCampaign(id, run.at);
      else if (run.kind === "pause") await relay.pauseCampaign(id);
      else if (run.kind === "resume") await relay.resumeCampaign(id);
      else await relay.cancelCampaign(id);
      return { ok: true as const };
    } catch (e) {
      return refused(e);
    }
  });
