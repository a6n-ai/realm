import type { Env } from "../../env";
import { relayCall } from "../notify/relay";
import type { CampaignClient } from "./service";

/** Gharka's Relay app as a campaign client; null when Relay is not set up for this kitchen (see relayCall). */
export async function campaignClient(env: Env): Promise<CampaignClient | null> {
  const call = await relayCall(env);
  if (!call) return null;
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

export type { RelayCall } from "../notify/relay";
