import { Suspense } from "react";
import { SectionCard } from "@foundry/design-system";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { requirePagePermission } from "@/lib/auth/guards";
import { campaignButtonsData, campaignListPageData, campaignSesQuota } from "@/lib/notifications/campaigns.page-data";
import { CAMPAIGNS_SPEC } from "@/lib/notifications/list-specs";
import type { CampaignSortColumn } from "@/lib/notifications/lists";
import { CampaignsTable, CampaignsTableSkeleton } from "../campaigns-table";
import { NewCampaignButtons } from "../new-campaign-buttons";
import { SesQuotaCards } from "../ses-quota-cards";

type SearchParams = Promise<Record<string, string | undefined>>;

// Queued/delivered counts change from a background drainer and an async SES
// webhook — a cached render would show a stale snapshot from whenever the
// page was last built.
export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ notification: ["read"] });
  return (
    <div className="space-y-6">
      <SectionDateRange />
      <Suspense fallback={null}>
        <SesQuotaCard />
      </Suspense>
      <SectionCard
        title="Campaigns"
        subtitle="Marketing sends. Every message carries an unsubscribe link and the sender's postal address."
        action={
          <Suspense fallback={<NewCampaignButtons />}>
            <Buttons searchParams={searchParams} />
          </Suspense>
        }
      >
        <Suspense fallback={<CampaignsTableSkeleton />}>
          <CampaignsData searchParams={searchParams} />
        </Suspense>
      </SectionCard>
    </div>
  );
}

async function Buttons({ searchParams }: { searchParams: SearchParams }) {
  return <NewCampaignButtons {...await campaignButtonsData((await searchParams).emailGroup)} />;
}

// Best-effort: nothing is shown when SES will not say.
async function SesQuotaCard() {
  return <SesQuotaCards quota={await campaignSesQuota()} />;
}

async function CampaignsData({ searchParams }: { searchParams: SearchParams }) {
  return <CampaignsTable spec={CAMPAIGNS_SPEC} {...await campaignListPageData(await searchParams)} />;
}

export type { CampaignSortColumn };
