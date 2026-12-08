import { Suspense } from "react";
import { SectionCard, SkeletonStatCards } from "@/components/ds";
import { TemplateList } from "@/components/notifications/template-list";
import { requirePagePermission } from "@/lib/auth/guards";
import { templateListPageData } from "@/lib/notifications/templates.page-data";
import { BulkTemplates } from "../bulk-templates";
import { TemplateListSkeleton } from "../template-list-skeleton";
import { TemplateStats } from "../template-stats";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function NotificationTemplatesPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ notification: ["read"] });
  return (
    <div className="space-y-6">
      <Suspense fallback={<SkeletonStatCards count={3} className="grid-cols-2 sm:grid-cols-3" />}>
        <TemplateStatsData />
      </Suspense>

      <Suspense fallback={null}>
        <BulkTemplates />
      </Suspense>

      <SectionCard title="Templates" subtitle="A channel with no template does not send. Select an event to edit.">
        <Suspense fallback={<TemplateListSkeleton />}>
          <TemplateListData searchParams={searchParams} />
        </Suspense>
      </SectionCard>
    </div>
  );
}

async function TemplateStatsData() {
  return <TemplateStats {...await templateListPageData({})} />;
}

async function TemplateListData({ searchParams }: { searchParams: SearchParams }) {
  const { items, sort } = await templateListPageData(await searchParams);
  return <TemplateList items={items} sort={sort} />;
}
