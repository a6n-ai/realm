import { createFileRoute, redirect } from "@tanstack/react-router";
import { RelayCampaignsScreen } from "@/components/campaigns/relay-campaigns-screen";
import { loadCampaignsMode, mintRelayToken } from "../../../../lib/relay-embed.fns";

// A brand on Relay builds campaigns here. Anywhere else drafts are created by a form post, and old bookmarks land on the list.
export const Route = createFileRoute("/dashboard/notifications/campaigns/new")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  loader: async ({ deps }) => {
    const mode = await loadCampaignsMode({ data: { site: deps.site } });
    if (!mode.onRelay) throw redirect({ to: "/dashboard/notifications/campaigns", statusCode: 307 });
    return { mode, initial: await mintRelayToken({ data: { brand: mode.brand } }) };
  },
  component: function NewCampaignPage() {
    const { mode, initial } = Route.useLoaderData();
    const edit = Route.useSearch().edit;
    return <RelayCampaignsScreen key={edit ?? "new"} brand={mode.brand} initial={initial} screen={{ kind: "form", ...(edit ? { id: edit } : {}) }} />;
  },
});
