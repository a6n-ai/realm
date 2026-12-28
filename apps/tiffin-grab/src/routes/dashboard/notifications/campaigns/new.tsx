import { createFileRoute, redirect } from "@tanstack/react-router";
import { RelayCampaignEditor } from "@/components/campaigns/relay-campaign-editor";
import { RelayCampaignFrame } from "@/components/campaigns/relay-campaign-frame";
import { RelayCampaignEditorSkeleton } from "@/components/campaigns/relay-campaign-editor-skeleton";
import { relayPath } from "@/lib/relay/embed-paths";
import { loadRelayCampaignEditor } from "../../../../lib/relay-embed.fns";

// A brand on Relay builds campaigns here. Anywhere else drafts are created by a form post, and old bookmarks land on the list.
export const Route = createFileRoute("/dashboard/notifications/campaigns/new")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  // Always read again: an email kept from an earlier visit could be older than the saved one, and Relay refuses edits to it.
  gcTime: 0,
  loaderDeps: ({ search }) => ({ site: search.site, edit: search.edit }),
  loader: async ({ deps }) => {
    const data = await loadRelayCampaignEditor({ data: { site: deps.site, id: deps.edit } });
    if (!data.mode.onRelay || data.missing) throw redirect({ to: "/dashboard/notifications/campaigns", statusCode: 307 });
    return data;
  },
  pendingComponent: RelayCampaignEditorSkeleton,
  component: function NewCampaignPage() {
    const { mode, campaign, lists, audiences, senders, footer, design, templates } = Route.useLoaderData();
    return (
      <RelayCampaignFrame brand={mode.brand} title={campaign ? "Edit campaign" : "New campaign"}>
        <RelayCampaignEditor key={campaign?.id ?? "new"} brand={mode.brand} lists={lists} audiences={audiences} senders={senders} footer={footer} design={design} templates={templates} {...(campaign ? { campaign } : {})} />
      </RelayCampaignFrame>
    );
  },
});
