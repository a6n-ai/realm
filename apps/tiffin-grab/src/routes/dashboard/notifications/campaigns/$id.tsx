import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/campaigns/[id]/loading";
import { BulkRunsList } from "@/app/(dashboard)/dashboard/notifications/campaigns/[id]/bulk-runs-list";
import { CampaignView } from "@/app/(dashboard)/dashboard/notifications/campaigns/[id]/campaign-view";
import { LogsTable } from "@/app/(dashboard)/dashboard/notifications/logs/logs-table";
import { RelayCampaignsScreen } from "@/components/campaigns/relay-campaigns-screen";
import { LOGS_SPEC } from "@/lib/notifications/list-specs";
import { loadCampaign } from "../../../../lib/campaigns.fns";
import { isOldCampaign, loadCampaignsMode, mintRelayToken } from "../../../../lib/relay-embed.fns";

export const Route = createFileRoute("/dashboard/notifications/campaigns/$id")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: async ({ params, deps }) => {
    const mode = await loadCampaignsMode({ data: { site: deps.query.site } });
    // A TiffinGrab id keeps its old page; a Relay campaign has a Relay id, so the two never meet.
    if (mode.onRelay && !(await isOldCampaign({ data: params.id }))) return { relay: true as const, mode, id: params.id, initial: await mintRelayToken({ data: { brand: mode.brand } }) };
    return { relay: false as const, closed: mode.gated && !mode.onRelay, ...(await loadCampaign({ data: { id: params.id, query: deps.query } })) };
  },
  pendingComponent: Loading,
  component: function CampaignPage() {
    const data = Route.useLoaderData();
    if (data.relay) return <RelayCampaignsScreen key={data.id} brand={data.mode.brand} initial={data.initial} screen={{ kind: "view", id: data.id }} />;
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
