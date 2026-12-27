import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { WalletCardsIcon } from "lucide-react";
import { Panel } from "@foundry/ui/admin/panel";
import { usePaymentActions } from "../../../../components/payments/actions";
import { dateTime, methodLabel, PaymentBadge } from "../../../../components/payments/format";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { paymentsFn } from "../../../../lib/payments/payments.fns";
import { PAYMENT_PAGE } from "../../../../lib/payments/service";
import { PAYMENT_METHODS, PAYMENT_TABS, type PaymentTab } from "../../../../lib/payments/schemas";
import { formatAed } from "../../../../lib/plan-builder";
import { ListToolbar, type Facet } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";

type Search = { tab?: PaymentTab; q?: string; method?: string; page?: number };
type Method = (typeof PAYMENT_METHODS)[number];
const FACETS: Facet[] = [{ key: "method", label: "Method", options: PAYMENT_METHODS.map((m) => ({ value: m, label: methodLabel(m) })) }];
const TAB_LABEL: Record<PaymentTab, string> = { all: "All", pending: "Links out", paid: "Paid", refunded: "Refunded" };

export const Route = createFileRoute("/app/staff/payments/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "method"), tab: PAYMENT_TABS.find((t) => t === s.tab) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => paymentsFn({ data: { tab: deps.tab ?? "all", q: deps.q, method: deps.method as Method | undefined, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Payments" crumbs={[{ label: "Payments" }]} />
      <PaymentsHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: PaymentsPage,
});

// Also what shows while the list loads, so tabs, search and filter never leave the page.
function PaymentsHead({ facets }: { facets?: Facet[] }) {
  return (
    <>
      <SearchTabs param="tab" reset={["page"]} tabs={PAYMENT_TABS.map((t) => ({ value: t, label: TAB_LABEL[t] }))} />
      <ListToolbar placeholder="Search customer, order id or reference" facets={facets} />
    </>
  );
}

function PaymentsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const actions = usePaymentActions({ canCreate: data?.canCreate ?? false, canRefund: data?.canRefund ?? false });
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title="Payments" crumbs={[{ label: "Payments" }]} />
      <PaymentsHead facets={FACETS} />
      <Panel>
        <ResourceTable
          label="Payments"
          rows={data.rows}
          offset={(data.page - 1) * PAYMENT_PAGE}
          rowKey={(p) => p.id}
          rowLabel={(p) => `${p.customerName}, ${formatAed(p.amountAed)}`}
          rowHref={(p) => ({ to: `/app/staff/payments/${p.id}` })}
          menu={actions.menu}
          empty={
            search.q || search.method ? (
              "No payment matches that search."
            ) : (
              <EmptyState icon={WalletCardsIcon} title="No payments here" description="Record a payment or send a Stripe link from an order's Payment card." />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (p) => p.customerName },
            { header: "Method", cell: (p) => methodLabel(p.method) },
            { header: "Amount", numeric: true, cell: (p) => formatAed(p.amountAed) },
            { header: "Refunded", numeric: true, secondary: true, cell: (p) => (p.refundedAed > 0 ? formatAed(p.refundedAed) : "—") },
            { header: "Reference", secondary: true, cell: (p) => p.reference ?? "—" },
            { header: "When", secondary: true, cell: (p) => dateTime.format(p.paidAt ?? p.createdAt) },
            { header: "Status", cell: (p) => <PaymentBadge status={p.status} refundedAed={p.refundedAed} amountAed={p.amountAed} link={p.checkoutUrl !== null} /> },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {actions.dialogs}
    </>
  );
}
