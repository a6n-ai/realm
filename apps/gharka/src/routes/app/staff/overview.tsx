import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { aedText, shortDate } from "../../../components/orders/format";
import { Stat } from "../../../components/page/stat";
import { PageHeader } from "../../../components/shell/page-header";
import { errorText } from "../../../lib/error-copy";
import { overviewFn } from "../../../lib/overview/overview.fns";

const CRUMBS = [{ label: "Overview" }];

export const Route = createFileRoute("/app/staff/overview")({
  loader: () => overviewFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Overview" crumbs={CRUMBS} />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OverviewPage,
});

function OverviewPage() {
  const data = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  if (!data) return <DeniedState />;
  const first = shell.user.name.split(" ")[0];
  const { orders, leads, collectedThisMonthAed: collected } = data;
  return (
    <>
      <PageHeader title={first ? `Hi ${first}` : "Overview"} crumbs={CRUMBS} />
      <div className="grid content-start gap-6 px-4 pb-8">
        <p className="text-sm text-muted-foreground">{shortDate(data.today)}</p>
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="At a glance">
          {orders ? <Stat label="Deliveries today" value={orders.deliveriesToday} hint="days still scheduled" to="/app/staff/orders" /> : null}
          {orders ? <Stat label="Active plans" value={orders.activePlans} hint="running today" to="/app/staff/orders" /> : null}
          {leads ? <Stat label="Open leads" value={leads.open} hint="not converted or lost" to="/app/staff/inquiries" /> : null}
          {collected === null ? null : <Stat label="Collected" value={aedText(collected)} hint="paid this month, less their refunds" to="/app/staff/payments" />}
        </section>
        {orders || leads ? (
          <section className="grid gap-3">
            <h2 className="text-sm font-medium">Needs action</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {leads ? <Stat label="Follow-ups due" value={leads.due} hint="leads to call back" to="/app/staff/inquiries" /> : null}
              {orders ? <Stat label="Plans ending" value={orders.endingSoon} hint="3 days or fewer left, not renewed" to="/app/staff/orders" /> : null}
              {orders ? <Stat label="Unpaid orders" value={orders.unpaid} hint="nothing or part paid" to="/app/staff/orders" /> : null}
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
