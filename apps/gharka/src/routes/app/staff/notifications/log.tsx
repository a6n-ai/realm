import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { Badge } from "@foundry/ui/admin/badge";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import { dateTime } from "../../../../components/payments/format";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { EMAIL_PAGE } from "../../../../lib/notify/log";
import { emailsFn } from "../../../../lib/notify/notify.fns";

type Search = { q?: string; page?: number };
const EVENT_LABEL: Record<string, string> = {
  order_created: "Order booked",
  order_cancelled: "Order cancelled",
  payment_received: "Payment received",
  refund_issued: "Refund",
  wallet_credited: "Wallet credit",
  holiday_declared: "Kitchen closed",
  holiday_removed: "Kitchen open again",
  ticket_created: "Support request",
  ticket_reply: "Support reply",
  ticket_resolved: "Request resolved",
};
const STATUS_LABEL: Record<string, string> = { pending: "Waiting", sent: "Sent", suppressed: "Not sent (unsubscribed)", failed: "Failed" };
const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Email log" }];

export const Route = createFileRoute("/app/staff/notifications/log")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => emailsFn({ data: { q: deps.q, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Email log" crumbs={crumbs} />
      <NotificationsHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: NotificationsPage,
});

// Also what shows while the list loads, so tabs and search never leave the page.
function NotificationsHead() {
  const [q, setQ] = useUrlFilter("q");
  return (
    <>
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search customer or email" />} />
    </>
  );
}

function NotificationsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title="Email log" crumbs={crumbs} />
      <NotificationsHead />
      <Panel>
        <ResourceTable
          label="Emails to customers"
          rows={data.rows}
          offset={(data.page - 1) * EMAIL_PAGE}
          rowKey={(m) => m.id}
          rowLabel={(m) => `${EVENT_LABEL[m.event] ?? m.event} to ${m.email}`}
          empty={
            search.q ? (
              "No email matches that search."
            ) : (
              <EmptyState icon={MailIcon} title="No emails yet" description="Order, payment, wallet, holiday and support emails to customers show up here." />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (m) => m.orderCustomer || m.email },
            { header: "Email", secondary: true, cell: (m) => m.email },
            { header: "About", cell: (m) => EVENT_LABEL[m.event] ?? m.event },
            { header: "When", secondary: true, cell: (m) => dateTime.format(m.sentAt ?? m.createdAt) },
            {
              header: "Status",
              cell: (m) => (
                <Badge variant={m.status === "failed" ? "destructive" : "outline"} title={m.error ?? undefined}>
                  {STATUS_LABEL[m.status] ?? m.status}
                </Badge>
              ),
            },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} hasNext={data.hasNext} />
      </div>
    </>
  );
}
