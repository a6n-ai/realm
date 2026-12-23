import { createFileRoute } from "@tanstack/react-router";
import { BanknoteIcon, CoinsIcon, TrendingDownIcon, TrendingUpIcon, WalletIcon } from "lucide-react";
import { BalancesTable } from "@/app/(dashboard)/dashboard/wallet/balances/balances-table";
import Loading from "@/app/(dashboard)/dashboard/wallet/balances/loading";
import { StatCards } from "@/components/dashboard/stat-cards";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { loadWalletBalances } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/balances")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadWalletBalances({ data: deps.search }),
  pendingComponent: Loading,
  component: function WalletBalances() {
    const { stats, heldOn, withBalanceHref, ...table } = Route.useLoaderData();
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SectionDateRange />
          </div>
          <StatCards
            items={[
              { label: "Coins outstanding", value: stats.outstanding.toLocaleString(), icon: CoinsIcon, hint: heldOn },
              { label: "Money value", value: stats.value, icon: BanknoteIcon, hint: `${heldOn}, at the current rate` },
              { label: "Wallets with a balance", value: stats.walletsWithBalance.toLocaleString(), icon: WalletIcon, hint: heldOn, href: withBalanceHref },
              { label: "Coins earned", value: stats.earned.toLocaleString(), icon: TrendingUpIcon, hint: "in selected range" },
              { label: "Coins redeemed", value: stats.redeemed.toLocaleString(), icon: TrendingDownIcon, hint: "in selected range" },
            ]}
          />
        </div>
        <SectionCard title="Balances" subtitle="Balance and Value are as of the end of the selected range; Earned and Redeemed are within it.">
          <BalancesTable {...table} />
        </SectionCard>
      </div>
    );
  },
});
