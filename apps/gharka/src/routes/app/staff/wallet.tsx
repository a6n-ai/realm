import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CoinsIcon } from "lucide-react";
import { useState } from "react";
import { Panel } from "@foundry/ui/admin/panel";
import { dateTime } from "../../../components/payments/format";
import { PageHeader } from "../../../components/shell/page-header";
import { AdjustWalletDialog } from "../../../components/wallet/adjust-dialog";
import { errorText } from "../../../lib/error-copy";
import { formatAed } from "../../../lib/plan-builder";
import { WALLET_PAGE, type WalletBalanceRow } from "../../../lib/wallet/service";
import type { WALLET_BALANCES } from "../../../lib/wallet/schemas";
import { walletsFn } from "../../../lib/wallet/wallet.fns";
import { ListToolbar, type Facet } from "../../../components/page/list-toolbar";
import { listSearch } from "../../../components/page/paging";

type Search = { q?: string; balance?: string; page?: number };

type Balance = (typeof WALLET_BALANCES)[number];
const FACETS: Facet[] = [{ key: "balance", label: "Balance", options: [{ value: "credit", label: "In credit" }, { value: "zero", label: "Zero balance" }] }];

export const Route = createFileRoute("/app/staff/wallet")({
  validateSearch: (s: Record<string, unknown>): Search => listSearch(s, "balance"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => walletsFn({ data: { q: deps.q, balance: deps.balance as Balance | undefined, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Wallet" crumbs={[{ label: "Wallet" }]} />
      <WalletHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: WalletPage,
});

// Also what shows while the list loads, so search and filter never leave the page.
function WalletHead({ facets }: { facets?: Facet[] }) {
  return <ListToolbar placeholder="Search customer or phone" facets={facets} />;
}

function WalletPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const [adjusting, setAdjusting] = useState<WalletBalanceRow | null>(null);
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title="Wallet" crumbs={[{ label: "Wallet" }]} />
      <p className="px-4 pb-3 text-sm text-muted-foreground">
        Customers' AED credit: <span className="font-mono tabular-nums text-foreground">{formatAed(data.totalAed)}</span> held in total. Give a first credit from the customer's page.
      </p>
      <WalletHead facets={FACETS} />
      <Panel>
        <ResourceTable
          label="Wallets"
          rows={data.rows}
          offset={(data.page - 1) * WALLET_PAGE}
          rowKey={(w) => w.customerId}
          rowLabel={(w) => w.customerName}
          rowHref={(w) => ({ to: `/app/staff/customers/${w.customerId}` })}
          menu={(w) => [{ label: "Credit or debit", onSelect: () => setAdjusting(w), hidden: !data.canAdjust }]}
          empty={search.q || search.balance ? "No wallet matches that search." : <EmptyState icon={CoinsIcon} title="No wallet credit yet" description="Open a customer and use Credit or debit on their Wallet card." />}
          columns={[
            { header: "Customer", kind: "name", cell: (w) => w.customerName },
            { header: "Phone", secondary: true, cell: (w) => w.phone ?? "—" },
            { header: "Balance", numeric: true, cell: (w) => formatAed(w.balanceAed) },
            { header: "Last change", secondary: true, cell: (w) => dateTime.format(w.lastAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {adjusting ? <AdjustWalletDialog customerId={adjusting.customerId} customerName={adjusting.customerName} balanceAed={adjusting.balanceAed} onClose={() => setAdjusting(null)} /> : null}
    </>
  );
}
