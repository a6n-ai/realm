import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Skeleton } from "@foundry/ui/skeleton";
import { MarkSectionRead } from "@/components/dashboard/mark-section-read";
import { RecommendationGridSkeleton } from "@/components/dashboard/next-item/recommendation-grid";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { requirePagePermission } from "@/lib/auth/guards";
import { inquiriesFrame, inquiryStats, leadQueueData, newInquiryData, nextLeadsData, nextRenewalsData, renewalQueueData } from "@/lib/inquiries/inquiries-list.page-data";
import { ME } from "@/lib/list/presets";
import { InquiriesChrome } from "../inquiries-chrome";
import { InquiriesListSkeleton } from "../inquiries-list";
import { InquiryQueueFrame, InquiryStatsView, LeadQueueView, NewInquiryActions, NextLeadsView, NextRenewalsView } from "../list-views";
import { RenewalsQueueSkeleton, RenewalsQueueView } from "../renewals-queue";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function InquiriesPage({ searchParams }: { searchParams: SearchParams }) {
  // A bare landing shows the viewer's own inquiries; links that carry filters (cards, drill-downs) keep their meaning.
  if (Object.keys(await searchParams).length === 0) redirect(`/dashboard/inquiries?owner=${ME}`);
  const renewalsView = (await searchParams).view === "renewals";
  return (
    <InquiriesChrome
      addActions={
        <Suspense fallback={<Skeleton className="h-9 w-32" />}>
          <NewInquiryAction />
        </Suspense>
      }
      stats={
        <Suspense fallback={<StatCardsSkeleton count={5} />}>
          <InquiryStats searchParams={searchParams} />
        </Suspense>
      }
      next={
        <Suspense fallback={renewalsView ? <RecommendationGridSkeleton title="Next renewals" /> : <RecommendationGridSkeleton title="Next leads" />}>
          <NextLead searchParams={searchParams} />
          <NextRenewals searchParams={searchParams} />
        </Suspense>
      }
      queue={
        <Suspense fallback={renewalsView ? <RenewalsQueueSkeleton /> : <InquiriesListSkeleton />}>
          <QueueSection searchParams={searchParams} />
        </Suspense>
      }
    >
      <MarkSectionRead section="inquiries" />
    </InquiriesChrome>
  );
}

async function NewInquiryAction() {
  await requirePagePermission({ inquiry: ["read"] });
  return <NewInquiryActions data={await newInquiryData()} />;
}

async function InquiryStats({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ inquiry: ["read"] });
  return <InquiryStatsView items={await inquiryStats(await searchParams)} />;
}

async function NextLead({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ inquiry: ["read"] });
  const data = await nextLeadsData(await searchParams);
  return data && <NextLeadsView data={data} />;
}

async function NextRenewals({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ inquiry: ["read"] });
  const data = await nextRenewalsData(await searchParams);
  return data && <NextRenewalsView data={data} />;
}

async function QueueSection({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ inquiry: ["read"] });
  const sp = await searchParams;
  const { view, canRenewals } = await inquiriesFrame(sp);
  return (
    <InquiryQueueFrame view={view} canRenewals={canRenewals} owner={sp.owner}>
      {view === "renewals" ? <Renewals sp={sp} /> : <Leads sp={sp} />}
    </InquiryQueueFrame>
  );
}

async function Leads({ sp }: { sp: Record<string, string | undefined> }) {
  await requirePagePermission({ inquiry: ["read"] });
  const data = await leadQueueData(sp);
  return data && <LeadQueueView data={data} />;
}

async function Renewals({ sp }: { sp: Record<string, string | undefined> }) {
  await requirePagePermission({ order: ["read"] });
  const data = await renewalQueueData(sp);
  return data && <RenewalsQueueView data={data} search={sp} />;
}
