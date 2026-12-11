import { getDb } from "../../db/client";
import type { Env } from "../../env";
import { readSecret } from "../secrets";
import { soleOrganization } from "./audience";
import type { CampaignClient } from "./service";

type Rpc = Record<string, (apiKey: string, ...args: unknown[]) => Promise<unknown>>;

/**
 * Gharka's Relay app through the RELAY service binding, its key bound. Null when there is no key (local dev, or a store
 * without the secret), or when more than one organisation exists, so a screen says "not set up" instead of showing one kitchen's campaigns to another.
 */
export async function campaignClient(env: Env): Promise<CampaignClient | null> {
  if (!env.RELAY) return null;
  const apiKey = await readSecret(env.RELAY_API_KEY).catch(() => undefined);
  if (!apiKey || !(await soleOrganization(getDb(env)))) return null;
  const rpc = env.RELAY as unknown as Rpc;
  const call = <T>(method: string, ...args: unknown[]) => rpc[method]!(apiKey, ...args) as Promise<T>;
  return {
    listCampaigns: (cursor, filter) => call("listCampaigns", cursor, filter),
    listLists: () => call("listLists"),
    getCampaign: (id) => call("getCampaign", id),
    campaignStats: (id) => call("campaignStats", id),
    createCampaign: (input) => call("createCampaign", input),
    updateCampaign: (id, patch) => call("updateCampaign", id, patch),
    scheduleCampaign: (id, at) => call("scheduleCampaign", id, at),
    pauseCampaign: (id) => call("pauseCampaign", id),
    resumeCampaign: (id) => call("resumeCampaign", id),
    cancelCampaign: (id) => call("cancelCampaign", id),
  };
}
