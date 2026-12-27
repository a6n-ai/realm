import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Badge } from "@foundry/ui/admin/badge";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import { dateTime } from "../../../../components/payments/format";
import { EVENT_INFO } from "../../../../lib/notify/templates";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { EMAIL_PAGE } from "../../../../lib/notify/log";
import type { EMAIL_STATUSES } from "../../../../lib/notify/schemas";
import { emailsFn } from "../../../../lib/notify/notify.fns";
import { ListToolbar, type Facet } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";

type Search = { q?: string; status?: string; event?: string; page?: number };
const EVENT_LABEL: Record<string, string> = Object.fromEntries(Object.entries(EVENT_INFO).map(([event, { label }]) => [event, label]));
const STATUS_LABEL: Record<string, string> = { pending: "Waiting", sent: "Sent", suppressed: "Not sent (unsubscribed)", failed: "Failed" };
type EmailStatus = (typeof EMAIL_STATUSES)[number];
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const FACETS: Facet[] = [
  { key: "status", label: "Status", options: options(STATUS_LABEL) },
  { key: "event", label: "About", options: options(EVENT_LABEL) },
];
const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Email log" }];

export const Route = createFileRoute("/app/staff/notifications/log")({
  validateSearch: (s: Record<string, unknown>): Search => listSearch(s, "status", "event"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => emailsFn({ data: { q: deps.q, status: deps.status as EmailStatus | undefined, event: deps.event, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Email log" crumbs={crumbs} />
      <NotificationsHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: NotificationsPage,
});

// Also what shows while the list loads, so search and filter never leave the page.
function NotificationsHead({ facets }: { facets?: Facet[] }) {
  return <ListToolbar placeholder="Search customer or email" facets={facets} />;
}

function NotificationsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title="Email log" crumbs={crumbs} />
      <NotificationsHead facets={FACETS} />
      <Panel>
        <ResourceTable
          label="Emails to customers"
          rows={data.rows}
          offset={(data.page - 1) * EMAIL_PAGE}
          rowKey={(m) => m.id}
          rowLabel={(m) => `${EVENT_LABEL[m.event] ?? m.event} to ${m.email}`}
          empty={
            search.q || search.status || search.event ? (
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
        <Pager page={data.page} pages={data.pages} />
      </div>
    </>
  );
}
