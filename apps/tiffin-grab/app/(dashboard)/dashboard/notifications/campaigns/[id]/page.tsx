import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { campaignDetail, findCampaign } from "@/lib/notifications/campaigns.page-data";
import { LOGS_SPEC, loadNotificationLogs } from "@/lib/notifications/logs-query";
import { LogsTable, LogsTableSkeleton } from "../../logs/logs-table";
import { BulkRuns } from "./bulk-runs";
import { CampaignView } from "./campaign-view";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  await requirePagePermission({ notification: ["read"] });
  const { id } = await params;
  const row = await findCampaign(id);
  if (!row) notFound();
  const detail = await campaignDetail(row);

  return (
    <CampaignView
      detail={detail}
      step={(await searchParams).step}
      bulkRuns={
        <Suspense fallback={null}>
          <BulkRuns campaignId={row.id} timeZone={detail.timeZone} />
        </Suspense>
      }
      logs={
        <Suspense fallback={<LogsTableSkeleton />}>
          <CampaignLogsData campaignId={row.id} searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}

async function CampaignLogsData({ campaignId, searchParams }: { campaignId: bigint; searchParams: SearchParams }) {
  const sp = await searchParams;
  const { rows, sort, total, page, size } = await loadNotificationLogs(sp, { campaignId });
  return <LogsTable spec={LOGS_SPEC} rows={rows} sort={sort} total={total} page={page} size={size} />;
}
