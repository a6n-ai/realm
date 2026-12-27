import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CreditCardIcon, PhoneCallIcon, RefreshCwIcon } from "lucide-react";
import { shortDate } from "../../../components/orders/format";
import { ListCard, type ListRow } from "../../../components/page/list-card";
import { type Stat, StatCards } from "../../../components/page/stat";
import { PageHeader } from "../../../components/shell/page-header";
import { errorText } from "../../../lib/error-copy";
import { overviewFn } from "../../../lib/overview/overview.fns";
import { formatAed } from "../../../lib/plan-builder";

const CRUMBS = [{ label: "Overview" }];

export const Route = createFileRoute("/app/staff/overview")({
  loader: () => overviewFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Overview" crumbs={CRUMBS} />
      <PageLoading layout="cards" stats={4} rows={3} className="px-4 pb-4" />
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
  const stats: Stat[] = [];
  const todo: ListRow[] = [];
  if (orders) {
    stats.push({ label: "Deliveries today", value: orders.deliveriesToday, hint: "Days still scheduled", to: "/app/staff/orders" });
    stats.push({ label: "Active plans", value: orders.activePlans, hint: "Running today", to: "/app/staff/orders" });
  }
  if (leads) {
    stats.push({ label: "Open leads", value: leads.open, hint: "Not converted or lost", to: "/app/staff/inquiries" });
    todo.push({ label: "Follow-ups due", sub: "Leads to call back", count: leads.due, to: "/app/staff/inquiries", icon: PhoneCallIcon });
  }
  if (collected !== null) stats.push({ label: "Collected", value: formatAed(collected), hint: "Paid this month, less their refunds", to: "/app/staff/payments" });
  if (orders) {
    todo.push({ label: "Plans ending", sub: "3 days or fewer left, not renewed", count: orders.endingSoon, to: "/app/staff/orders", icon: RefreshCwIcon });
    todo.push({ label: "Unpaid orders", sub: "Nothing or part paid", count: orders.unpaid, to: "/app/staff/orders", icon: CreditCardIcon });
  }
  return (
    <>
      <PageHeader title={first ? `Hi ${first}` : "Overview"} crumbs={CRUMBS} />
      <div className="grid content-start gap-6 px-4 pb-8">
        <p className="text-sm text-muted-foreground">{shortDate(data.today)}</p>
        <StatCards items={stats} />
        <ListCard title="Needs action" rows={todo} />
      </div>
    </>
  );
}
