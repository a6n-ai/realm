import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { StatCards } from "../../../../components/page/stat";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { emailAnalyticsFn } from "../../../../lib/notify/notify.fns";
import { EVENT_INFO } from "../../../../lib/notify/templates";

const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Analytics" }];
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const label = (event: string) => EVENT_INFO[event as keyof typeof EVENT_INFO]?.label ?? event;

export const Route = createFileRoute("/app/staff/notifications/analytics")({
  loader: () => emailAnalyticsFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Analytics" crumbs={crumbs} />
      <PageLoading layout="cards" stats={4} rows={3} className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: AnalyticsPage,
});

function AnalyticsPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  const { totals, byEvent, days } = data;
  const peak = Math.max(1, ...days.map((d) => d.sent + d.other));
  const all = totals.sent + totals.suppressed + totals.failed + totals.pending;
  return (
    <>
      <PageHeader title="Analytics" crumbs={crumbs} />
      <p className="px-4 pb-4 text-sm text-muted-foreground">Automatic emails to customers over the last 30 days.</p>
      <div className="grid gap-6 pb-8">
        <div className="px-4">
        <StatCards
          items={[
            { label: "Sent", value: totals.sent, hint: all ? `${Math.round((totals.sent / all) * 100)}% of ${all}` : "Nothing yet" },
            { label: "Not sent, unsubscribed", value: totals.suppressed, hint: "The address asked not to be emailed", to: "/app/staff/notifications/unsubscribed" },
            { label: "Failed", value: totals.failed, hint: "Gave up after retries", to: "/app/staff/notifications/log" },
            { label: "Waiting", value: totals.pending, hint: "Queued or being retried" },
          ]}
        />
        </div>
        <Panel>
          <div className="grid gap-2 p-4">
            <p className="text-sm font-medium">Emails per day</p>
            <div role="img" aria-label={`Emails per day for 30 days, busiest day ${peak}`} className="flex h-32 items-end gap-0.5">
              {days.map((d) => (
                <div key={d.date} title={`${day.format(new Date(`${d.date}T00:00:00Z`))}: ${d.sent} sent, ${d.other} not sent`} className="flex h-full flex-1 flex-col justify-end gap-px">
                  <div className="bg-muted-foreground/40" style={{ height: `${(d.other / peak) * 100}%` }} />
                  <div className="bg-primary" style={{ height: `${(d.sent / peak) * 100}%` }} />
                </div>
              ))}
            </div>
            <p className="flex justify-between text-xs text-muted-foreground">
              <span>{day.format(new Date(`${days[0]!.date}T00:00:00Z`))}</span>
              <span className="flex items-center gap-3">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2 bg-primary" />
                  Sent
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2 bg-muted-foreground/40" />
                  Not sent or waiting
                </span>
              </span>
              <span>Today</span>
            </p>
          </div>
        </Panel>
        <Panel>
          <ResourceTable
            label="Emails by kind"
            rows={byEvent}
            rowKey={(r) => r.event}
            rowLabel={(r) => label(r.event)}
            empty="No emails in the last 30 days."
            columns={[
              { header: "Email", kind: "name", cell: (r) => label(r.event) },
              { header: "Sent", numeric: true, cell: (r) => r.sent },
              { header: "Unsubscribed", numeric: true, secondary: true, cell: (r) => r.suppressed },
              { header: "Failed", numeric: true, secondary: true, cell: (r) => r.failed },
              { header: "Waiting", numeric: true, secondary: true, cell: (r) => r.pending },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
