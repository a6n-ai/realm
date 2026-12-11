import { Await, createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/campaigns/(index)/loading";
import { CampaignsTable } from "@/app/(dashboard)/dashboard/notifications/campaigns/campaigns-table";
import { NewCampaignButtons } from "@/app/(dashboard)/dashboard/notifications/campaigns/new-campaign-buttons";
import { SesQuotaCards } from "@/app/(dashboard)/dashboard/notifications/campaigns/ses-quota-cards";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import { BackToCampaigns } from "@/components/campaigns/back-to-campaigns";
import { EmailGroupNotice } from "@/components/campaigns/email-group-notice";
import { RelayNotSetUpNotice } from "@/components/campaigns/relay-not-set-up-notice";
import { RelayCampaignList } from "@/components/campaigns/relay-campaign-list";
import { EarlierCampaignsLink } from "@/components/campaigns/relay-campaigns-screen";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { relayPath } from "@/lib/relay/embed-paths";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import { CAMPAIGNS_SPEC } from "@/lib/notifications/list-specs";
import { loadCampaigns, loadSesQuota } from "../../../../lib/campaigns.fns";
import { loadCampaignsMode, loadRelayCampaigns } from "../../../../lib/relay-embed.fns";

export const Route = createFileRoute("/dashboard/notifications/campaigns/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: async ({ deps }) => {
    const mode = await loadCampaignsMode({ data: { site: deps.query.site } });
    // `legacy` is the way to campaigns made before the move, so a brand on Relay can still read them.
    if (mode.onRelay && !deps.query.legacy) {
      const { q, status, site } = deps.query;
      return { mode, relay: true as const, list: await loadRelayCampaigns({ data: { site, q, status } }) };
    }
    // The quota is not awaited: SES must not hold up the list.
    return { mode, relay: false as const, quota: loadSesQuota().catch(() => null), ...(await loadCampaigns({ data: deps.query })) };
  },
  pendingComponent: Loading,
  component: function CampaignsPage() {
    const data = Route.useLoaderData();
    const search = Route.useSearch();
    const { emailGroup } = search;
    if (data.relay) {
      return (
        <div className="space-y-6">
          {emailGroup ? <EmailGroupNotice /> : null}
          <SitePicker site={siteOfBrand(data.mode.brand)} href="/dashboard/notifications/campaigns" />
          <SectionCard title="Campaigns" subtitle="Marketing sends. Every message carries an unsubscribe link and the sender's postal address.">
            <RelayCampaignList key={`${search.q}|${search.status}`} brand={data.mode.brand} initial={data.list} query={search} />
          </SectionCard>
          <EarlierCampaignsLink brand={data.mode.brand} />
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
