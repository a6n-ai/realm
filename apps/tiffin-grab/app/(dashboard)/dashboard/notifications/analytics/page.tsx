import { requirePagePermission } from "@/lib/auth/guards";
import { Suspense } from "react";
import { notificationOutbox } from "@/db/schema";
import { AnalyticsStatCards, AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { getChannelCounts, getNotificationBuckets, getStatusCounts } from "@/lib/analytics/notifications.service";
import { epochBoundsWhere, withDefaultMonth } from "@/lib/list/default-month";
import { notificationStatItems } from "@/lib/analytics/notification-analytics-view";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { PartsDonut, SegmentedBar } from "@/components/dashboard/analytics/charts";
import type { Tone } from "@/components/dashboard/analytics/chart-math";
import { SectionDateRange } from "@/components/filters/section-date-range";

const STATUS_TONE: Record<string, Tone> = { sent: "success", failed: "destructive", skipped: "muted" };

type SearchParams = Promise<Record<string, string | undefined>>;

async function createdWhere(searchParams: SearchParams) {
  return epochBoundsWhere(notificationOutbox.createdAt, await withDefaultMonth(await searchParams));
}

export default async function NotificationAnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ notification: ["read"] });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <SectionDateRange />
      </div>
      <Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}>
        <StatsData searchParams={searchParams} />
      </Suspense>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="By channel" subtitle="Where every queued notification is headed.">
          <Suspense fallback={<ChartSkeleton />}>
            <ChannelChart searchParams={searchParams} />
          </Suspense>
        </ChartCard>
        <ChartCard title="By status" subtitle="Delivered, failed, or still in flight.">
          <Suspense fallback={<ChartSkeleton />}>
            <StatusChart searchParams={searchParams} />
          </Suspense>
        </ChartCard>
      </div>
    </div>
  );
}

async function StatsData({ searchParams }: { searchParams: SearchParams }) {
  const sp = await withDefaultMonth(await searchParams);
  const v = await getNotificationBuckets(epochBoundsWhere(notificationOutbox.createdAt, sp));
  return <AnalyticsStatCards items={notificationStatItems(v, sp)} />;
}

async function ChannelChart({ searchParams }: { searchParams: SearchParams }) {
  const rows = await getChannelCounts(await createdWhere(searchParams));
  return <SegmentedBar withList parts={rows.map((r) => ({ label: r.channel, value: r.n }))} />;
}

async function StatusChart({ searchParams }: { searchParams: SearchParams }) {
  const rows = await getStatusCounts(await createdWhere(searchParams));
  return <PartsDonut caption="Notifications" parts={rows.map((r) => ({ label: r.status, value: r.n, tone: STATUS_TONE[r.status] ?? "chart" }))} />;
}
