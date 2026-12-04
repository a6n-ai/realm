import { Await, createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/campaigns/(index)/loading";
import { CampaignsTable } from "@/app/(dashboard)/dashboard/notifications/campaigns/campaigns-table";
import { NewCampaignButtons } from "@/app/(dashboard)/dashboard/notifications/campaigns/new-campaign-buttons";
import { SesQuotaCards } from "@/app/(dashboard)/dashboard/notifications/campaigns/ses-quota-cards";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { CAMPAIGNS_SPEC } from "@/lib/notifications/list-specs";
import { loadCampaigns, loadSesQuota } from "../../../../lib/campaigns.fns";

export const Route = createFileRoute("/dashboard/notifications/campaigns/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  // The quota is not awaited: SES must not hold up the list.
  loader: async ({ deps }) => ({ quota: loadSesQuota().catch(() => null), ...(await loadCampaigns({ data: deps.query })) }),
  pendingComponent: Loading,
  component: function CampaignsPage() {
    const { quota, table, buttons } = Route.useLoaderData();
    return (
      <div className="space-y-6">
        <SectionDateRange />
        <Await promise={quota} fallback={null}>
          {(q) => <SesQuotaCards quota={q} />}
        </Await>
        <SectionCard
          title="Campaigns"
          subtitle="Marketing sends. Every message carries an unsubscribe link and the sender's postal address."
          action={<NewCampaignButtons {...buttons} />}
        >
          <CampaignsTable spec={CAMPAIGNS_SPEC} {...table} />
        </SectionCard>
      </div>
    );
  },
});
