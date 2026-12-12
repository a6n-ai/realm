import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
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
import { walletsFn } from "../../../lib/wallet/wallet.fns";

type Search = { q?: string; page?: number };

export const Route = createFileRoute("/app/staff/wallet")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => walletsFn({ data: { q: deps.q, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Wallet" crumbs={[{ label: "Wallet" }]} />
      <WalletHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: WalletPage,
});

// Also what shows while the list loads, so tabs and search never leave the page.
function WalletHead() {
  const [q, setQ] = useUrlFilter("q");
  return (
    <>
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search customer or phone" />} />
    </>
  );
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
      <WalletHead />
      <Panel>
        <ResourceTable
          label="Wallets"
          rows={data.rows}
          offset={(data.page - 1) * WALLET_PAGE}
          rowKey={(w) => w.customerId}
          rowLabel={(w) => w.customerName}
          rowHref={(w) => ({ to: `/app/staff/customers/${w.customerId}` })}
          menu={(w) => [{ label: "Credit or debit", onSelect: () => setAdjusting(w), hidden: !data.canAdjust }]}
          empty={search.q ? "No wallet matches that search." : <EmptyState icon={CoinsIcon} title="No wallet credit yet" description="Open a customer and use Credit or debit on their Wallet card." />}
          columns={[
            { header: "Customer", kind: "name", cell: (w) => w.customerName },
            { header: "Phone", secondary: true, cell: (w) => w.phone ?? "—" },
            { header: "Balance", numeric: true, cell: (w) => formatAed(w.balanceAed) },
            { header: "Last change", secondary: true, cell: (w) => dateTime.format(w.lastAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} hasNext={data.hasNext} />
      </div>
      {adjusting ? <AdjustWalletDialog customerId={adjusting.customerId} customerName={adjusting.customerName} balanceAed={adjusting.balanceAed} onClose={() => setAdjusting(null)} /> : null}
    </>
  );
}
