"use client";

import { useRouter as useRouteRouter } from "@tanstack/react-router";
import type { SegmentSummary } from "@relay/sdk";
import { CampaignDetail } from "@relay/ui";
import type { RelayCampaign, RelayCampaignStats } from "@/lib/relay/client";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import { relayPath } from "@/lib/relay/embed-paths";
import { useRouter } from "@/lib/web/navigation";
import { runRelayCampaign, type Brand } from "@/src/lib/relay-embed.fns";

/** Relay's campaign screen on what the route loaded; a button runs on the server and the route loads again. */
export function RelayCampaignDetail({ brand, campaign, stats, lists }: { brand: Brand; campaign: RelayCampaign; stats: RelayCampaignStats; lists?: SegmentSummary[] }) {
  const router = useRouter();
  const routes = useRouteRouter();
  return (
    <CampaignDetail
      campaign={campaign}
      stats={stats}
      segments={lists}
      onBack={() => router.push(relayPath(brand, { kind: "list" }))}
      onEdit={(id) => router.push(relayPath(brand, { kind: "form", id }))}
      run={async (run) => {
        const done = await runRelayCampaign({ data: { site: siteOfBrand(brand), id: campaign.id, run } });
        if (!done.ok) throw new Error(done.message);
        await routes.invalidate();
      }}
    />
  );
}
