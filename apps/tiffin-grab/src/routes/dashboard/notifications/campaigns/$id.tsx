import { createFileRoute } from "@tanstack/react-router";
import { BulkRunsList } from "@/app/(dashboard)/dashboard/notifications/campaigns/[id]/bulk-runs-list";
import { CampaignView } from "@/app/(dashboard)/dashboard/notifications/campaigns/[id]/campaign-view";
import { LogsTable } from "@/app/(dashboard)/dashboard/notifications/logs/logs-table";
import { RelayCampaignDetail } from "@/components/campaigns/relay-campaign-detail";
import { RelayCampaignFrame } from "@/components/campaigns/relay-campaign-frame";
import { RelayCampaignGone } from "@/components/campaigns/relay-campaign-gone";
import { RelayCampaignDetailSkeleton } from "@/components/campaigns/relay-campaign-detail-skeleton";
import { LOGS_SPEC } from "@/lib/notifications/list-specs";
import { loadCampaign } from "../../../../lib/campaigns.fns";
import { loadRelayCampaignPage } from "../../../../lib/relay-embed.fns";

export const Route = createFileRoute("/dashboard/notifications/campaigns/$id")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: async ({ params, deps }) => {
    // A TiffinGrab id keeps its old page; a Relay campaign has a Relay id, so the two never meet.
    const page = await loadRelayCampaignPage({ data: { site: deps.query.site, id: params.id } });
    if (page.state === "ready") return { relay: true as const, mode: page.mode, id: params.id, page };
    if (page.state === "missing") return { relay: true as const, mode: page.mode, id: params.id, page: null };
    return { relay: false as const, closed: page.mode.gated && !page.mode.onRelay, ...(await loadCampaign({ data: { id: params.id, query: deps.query } })) };
  },
  pendingComponent: RelayCampaignDetailSkeleton,
  component: function CampaignPage() {
    const data = Route.useLoaderData();
    if (data.relay) {
      const { mode, page } = data;
      return (
        <RelayCampaignFrame brand={mode.brand} title="Campaign">
          {page ? <RelayCampaignDetail key={page.campaign.id} brand={mode.brand} campaign={page.campaign} stats={page.stats} lists={page.lists} /> : <RelayCampaignGone />}
        </RelayCampaignFrame>
      );
    }
    const { detail, runs, logs, closed } = data;
    return (
      <CampaignView
        key={detail.publicId}
        detail={detail}
        step={Route.useSearch().step}
        closed={closed}
        bulkRuns={<BulkRunsList runs={runs} timeZone={detail.timeZone} />}
        logs={logs && <LogsTable spec={LOGS_SPEC} {...logs} />}
      />
    );
  },
});
