import type { FacetDef } from "@foundry/design-system";
import type { RelayCampaignFilter, RelayCampaignStatus } from "./client";

export const RELAY_CAMPAIGN_STATUSES: readonly RelayCampaignStatus[] = ["draft", "scheduled", "sending", "paused", "sent", "cancelled"];

const label = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** The same search box and status pills the other list screens use; the URL carries `q` and `status`. */
export const RELAY_CAMPAIGNS_SPEC: FacetDef[] = [
  { kind: "search", fields: ["name"] },
  { kind: "pills", field: "status", label: "Status", options: RELAY_CAMPAIGN_STATUSES.map((value) => ({ value, label: label(value) })) },
];

/** The list's query string as Relay's filter: a blank search or an unknown status is no filter at all. */
export function campaignFilter(query: { q?: string | undefined; status?: string | undefined }): RelayCampaignFilter {
  const q = (query.q ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
  const status = RELAY_CAMPAIGN_STATUSES.find((s) => s === query.status);
  return { ...(q ? { q } : {}), ...(status ? { status } : {}) };
}
