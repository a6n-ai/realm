import { Await, createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/campaigns/(index)/loading";
import { CampaignsTable } from "@/app/(dashboard)/dashboard/notifications/campaigns/campaigns-table";
import { NewCampaignButtons } from "@/app/(dashboard)/dashboard/notifications/campaigns/new-campaign-buttons";
import { SesQuotaCards } from "@/app/(dashboard)/dashboard/notifications/campaigns/ses-quota-cards";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import { BackToCampaigns } from "@/components/campaigns/back-to-campaigns";
import { EmailGroupNotice } from "@/components/campaigns/email-group-notice";
import { RelayNotSetUpNotice } from "@/components/campaigns/relay-not-set-up-notice";
import { RelayCampaignsScreen } from "@/components/campaigns/relay-campaigns-screen";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { relayPath } from "@/lib/relay/embed-paths";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import { CAMPAIGNS_SPEC } from "@/lib/notifications/list-specs";
import { loadCampaigns, loadSesQuota } from "../../../../lib/campaigns.fns";
import { loadCampaignsMode, mintRelayToken } from "../../../../lib/relay-embed.fns";

export const Route = createFileRoute("/dashboard/notifications/campaigns/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: async ({ deps }) => {
    const mode = await loadCampaignsMode({ data: { site: deps.query.site } });
    // `legacy` is the way to campaigns made before the move, so a brand on Relay can still read them.
    if (mode.onRelay && !deps.query.legacy) return { mode, relay: true as const, initial: await mintRelayToken({ data: { brand: mode.brand } }) };
    // The quota is not awaited: SES must not hold up the list.
    return { mode, relay: false as const, quota: loadSesQuota().catch(() => null), ...(await loadCampaigns({ data: deps.query })) };
  },
  pendingComponent: Loading,
  component: function CampaignsPage() {
    const data = Route.useLoaderData();
    const { emailGroup } = Route.useSearch();
    if (data.relay) {
      return (
        <div className="space-y-6">
          {emailGroup ? <EmailGroupNotice /> : null}
          <RelayCampaignsScreen brand={data.mode.brand} initial={data.initial} screen={{ kind: "list" }} />
        </div>
      );
    }
    const { mode, quota, table, buttons } = data;
    const closed = mode.gated && !mode.onRelay;
    return (
      <div className="space-y-6">
        {closed ? <RelayNotSetUpNotice /> : null}
        {mode.onRelay ? <BackToCampaigns href={relayPath(mode.brand, { kind: "list" })} /> : null}
        {mode.anyOn ? <SitePicker site={siteOfBrand(mode.brand)} href="/dashboard/notifications/campaigns" /> : null}
        <SectionDateRange />
        <Await promise={quota} fallback={null}>
          {(q) => <SesQuotaCards quota={q} />}
        </Await>
        <SectionCard
          title="Campaigns"
          subtitle="Marketing sends. Every message carries an unsubscribe link and the sender's postal address."
          action={closed || mode.onRelay ? undefined : <NewCampaignButtons {...buttons} />}
        >
          <CampaignsTable spec={CAMPAIGNS_SPEC} {...table} />
        </SectionCard>
      </div>
    );
  },
});
