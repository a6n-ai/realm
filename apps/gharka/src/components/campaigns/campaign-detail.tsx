import type { Campaign, CampaignStats, SegmentSummary } from "@relay/sdk";
import { CampaignDetail as RelayCampaignDetail } from "@relay/ui";
import { useRouter } from "@tanstack/react-router";
import { runCampaignFn } from "../../lib/campaigns/campaigns.fns";
import { refusalText } from "./refusal-text";

/** Relay's campaign screen on what the route loaded; a button runs on the server and the route loads again. */
export function CampaignDetail({ campaign, stats, lists, canWrite, canSend }: { campaign: Campaign; stats: CampaignStats; lists: SegmentSummary[] | undefined; canWrite: boolean; canSend: boolean }) {
  const router = useRouter();
  return (
    <RelayCampaignDetail
      campaign={campaign}
      stats={stats}
      segments={lists}
      onBack={() => void router.navigate({ to: "/app/staff/campaigns" })}
      onEdit={canWrite ? (id) => void router.navigate({ to: "/app/staff/campaigns/new", search: { edit: id } }) : () => {}}
      run={async (run) => {
        if (!canSend) throw new Error("You can look at campaigns but not send them.");
        const done = await runCampaignFn({ data: { id: campaign.id, run } });
        if (!done.ok) throw new Error(refusalText(done));
        await router.invalidate();
      }}
    />
  );
}
