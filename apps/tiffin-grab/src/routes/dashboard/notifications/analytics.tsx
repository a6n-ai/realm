import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsStatCards } from "@/components/dashboard/stat-cards";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { PartsDonut, SegmentedBar } from "@/components/dashboard/analytics/charts";
import type { Tone } from "@/components/dashboard/analytics/chart-math";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { loadNotificationAnalytics } from "../../../lib/analytics.fns";

const STATUS_TONE: Record<string, Tone> = { sent: "success", failed: "destructive", skipped: "muted" };

export const Route = createFileRoute("/dashboard/notifications/analytics")({
  // The URL's query decides the date range; TanStack parses numeric values, the page's helpers expect strings.
  validateSearch: (search: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(search).map(([k, v]) => [k, String(v)])),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadNotificationAnalytics({ data: deps.search }),
  component: NotificationAnalyticsPage,
});

function NotificationAnalyticsPage() {
  const { items, channels, statuses } = Route.useLoaderData();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <SectionDateRange />
      </div>
      <AnalyticsStatCards items={items} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="By channel" subtitle="Where every queued notification is headed.">
          <SegmentedBar withList parts={channels.map((r) => ({ label: r.channel, value: r.n }))} />
        </ChartCard>
        <ChartCard title="By status" subtitle="Delivered, failed, or still in flight.">
          <PartsDonut caption="Notifications" parts={statuses.map((r) => ({ label: r.status, value: r.n, tone: STATUS_TONE[r.status] ?? "chart" }))} />
        </ChartCard>
      </div>
    </div>
  );
}
