import { createFileRoute } from "@tanstack/react-router";
import { CoinsIcon, ScaleIcon, ScrollTextIcon, ShoppingBagIcon, WalletIcon } from "lucide-react";
import { LedgerTable } from "@/app/(dashboard)/dashboard/wallet/ledger/ledger-table";
import Loading from "@/app/(dashboard)/dashboard/wallet/ledger/loading";
import { StatCards } from "@/components/dashboard/stat-cards";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { loadWalletLedger } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/ledger")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadWalletLedger({ data: deps.search }),
  pendingComponent: Loading,
  component: function WalletLedger() {
    const { stats, entriesHref, ...table } = Route.useLoaderData();
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SectionDateRange />
          </div>
          <StatCards
            items={[
              { label: "Coins earned", value: stats.earned.toLocaleString(), icon: CoinsIcon, hint: "in selected range" },
              { label: "Coins spent", value: stats.spent.toLocaleString(), icon: ShoppingBagIcon, hint: "net of returns" },
              { label: "Net", value: (stats.earned - stats.spent).toLocaleString(), icon: ScaleIcon, hint: "earned minus spent" },
              { label: "Active wallets", value: stats.wallets.toLocaleString(), icon: WalletIcon, hint: "with activity in range" },
              { label: "Entries", value: stats.entries.toLocaleString(), icon: ScrollTextIcon, hint: "ledger rows in range", href: entriesHref },
            ]}
          />
        </div>
        <SectionCard title="Ledger" subtitle="Every coin earned, redeemed or given. A text search spans all dates.">
          <LedgerTable {...table} />
        </SectionCard>
      </div>
    );
  },
});
