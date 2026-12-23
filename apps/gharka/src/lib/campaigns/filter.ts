import type { CampaignFilter } from "@relay/sdk";

export const CAMPAIGN_STATUSES = ["draft", "scheduled", "sending", "paused", "sent", "cancelled"] as const satisfies readonly NonNullable<CampaignFilter["status"]>[];

/** The list's query string as Relay's filter: a blank search or an unknown status is no filter at all. */
export function campaignFilter(query: { q?: string | undefined; status?: string | undefined }): CampaignFilter {
  const q = (query.q ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
  const status = CAMPAIGN_STATUSES.find((s) => s === query.status);
  return { ...(q ? { q } : {}), ...(status ? { status } : {}) };
}
