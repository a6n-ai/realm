import type { Campaign, CampaignFilter, CampaignPatch, CampaignStats, CampaignSummary, ListSummary } from "@relay/sdk";
import { isNotFound, relayFailure } from "./errors";
import { campaignFilter } from "./filter";

/** What a campaign screen asks of Relay, with the app's key already bound. */
export type CampaignClient = {
  listCampaigns(cursor?: string, filter?: CampaignFilter): Promise<{ rows: CampaignSummary[]; nextCursor: string | null }>;
  listLists(): Promise<ListSummary[]>;
  getCampaign(id: string): Promise<Campaign>;
  campaignStats(id: string): Promise<CampaignStats>;
  createCampaign(input: { name: string }): Promise<{ id: string }>;
  /** Drafts only: Relay refuses a campaign that is scheduled or sent. */
  updateCampaign(id: string, patch: CampaignPatch): Promise<Campaign>;
  /** `at` is epoch ms, within the next year. */
  scheduleCampaign(id: string, at: number): Promise<unknown>;
  pauseCampaign(id: string): Promise<unknown>;
  resumeCampaign(id: string): Promise<unknown>;
  cancelCampaign(id: string): Promise<unknown>;
};

export type CampaignRun = { kind: "schedule"; at: number } | { kind: "pause" } | { kind: "resume" } | { kind: "cancel" };
export type Refusal = { ok: false; message: string };

const orNull = <T>(p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    if (isNotFound(e)) return null;
    throw e;
  });

export function createCampaignService(client: CampaignClient) {
  /** A refusal is a value: a thrown error loses its message crossing the server function boundary. */
  const attempt = async <T>(fn: () => Promise<T>): Promise<T | Refusal> => {
    try {
      return await fn();
    } catch (e) {
      return { ok: false, message: relayFailure(e) };
    }
  };

  return {
    list: (query: { q?: string | undefined; status?: string | undefined }, cursor?: string) => client.listCampaigns(cursor, campaignFilter(query)),

    /** One campaign's page: the campaign and its counters go out together; the lists only name the audience, so a failed read costs the names, not the page. */
    async page(id: string) {
      const [campaign, stats, lists] = await Promise.all([orNull(client.getCampaign(id)), orNull(client.campaignStats(id)), client.listLists().catch(() => undefined)]);
      if (!campaign || !stats) return { state: "missing" as const };
      return { state: "ready" as const, campaign, stats, lists };
    },

    async editor(id?: string) {
      const [lists, campaign] = await Promise.all([client.listLists().catch((): ListSummary[] => []), id ? orNull(client.getCampaign(id)) : null]);
      return { campaign, lists, missing: Boolean(id) && campaign === null };
    },

    create: (name: string) => attempt(async () => ({ ok: true as const, id: (await client.createCampaign({ name })).id })),

    update: (id: string, patch: CampaignPatch) =>
      attempt(async () => {
        await client.updateCampaign(id, patch);
        return { ok: true as const };
      }),

    /** Schedule, pause, resume or cancel: Relay checks the campaign's state and answers a stale button with its own refusal. */
    run: (id: string, run: CampaignRun) =>
      attempt(async () => {
        if (run.kind === "schedule") await client.scheduleCampaign(id, run.at);
        else if (run.kind === "pause") await client.pauseCampaign(id);
        else if (run.kind === "resume") await client.resumeCampaign(id);
        else await client.cancelCampaign(id);
        return { ok: true as const };
      }),
  };
}
