import type { SegmentSummary } from "@relay/sdk";
import type { CampaignsMode } from "./embed-mode";
import type { RelayCampaign, RelayCampaignStats, RelayClient } from "./client";

export type CampaignPage =
  | { state: "off"; mode: CampaignsMode }
  /** A campaign TiffinGrab made before the move: it keeps its old page. */
  | { state: "old"; mode: CampaignsMode }
  | { state: "missing"; mode: CampaignsMode }
  | { state: "ready"; mode: CampaignsMode; campaign: RelayCampaign; stats: RelayCampaignStats; lists: SegmentSummary[] | undefined };

const notFound = (e: unknown) => e instanceof Error && e.message === "not found";
const orNull = <T>(p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    if (notFound(e)) return null;
    throw e;
  });

/**
 * One campaign for its page: the old-engine check, Relay's campaign and its counters go out together, because a Relay id and
 * an old id look alike and only the answers tell them apart. The counters of a campaign Relay does not know are never used.
 * The lists only name the audience, so a failed read costs the names, not the page.
 */
export async function campaignPage(
  id: string,
  mode: CampaignsMode,
  deps: { relay: () => RelayClient; isOld: (id: string) => Promise<boolean> },
): Promise<CampaignPage> {
  if (!mode.onRelay) return { state: "off", mode };
  const relay = deps.relay();
  const [old, campaign, stats, lists] = await Promise.all([
    deps.isOld(id),
    orNull(relay.getCampaign(id)),
    orNull(relay.campaignStats(id)),
    relay.listSegments().catch(() => undefined),
  ]);
  if (old) return { state: "old", mode };
  if (!campaign || !stats) return { state: "missing", mode };
  return { state: "ready", mode, campaign, stats, lists };
}
