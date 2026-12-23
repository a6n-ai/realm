import { createFileRoute } from "@tanstack/react-router";
import { CoinsIcon, GiftIcon, UserCheckIcon, UsersIcon, WalletIcon } from "lucide-react";
import { GiveCoinsFlowDialog } from "@/app/(dashboard)/dashboard/wallet/give/give-coins-flow-dialog";
import { GiveHistoryTable } from "@/app/(dashboard)/dashboard/wallet/give/give-history-table";
import { GiveOneCustomerDialog } from "@/app/(dashboard)/dashboard/wallet/give/give-one-customer-dialog";
import Loading from "@/app/(dashboard)/dashboard/wallet/give/loading";
import { StatCards } from "@/components/dashboard/stat-cards";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { loadGiveCoins } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/give")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadGiveCoins({ data: deps.search }),
  pendingComponent: Loading,
  component: function GiveCoins() {
    const { groupMissing, presetGroup, cities, maxRows, stats, groupsHref, exportQuery, ...table } = Route.useLoaderData();
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SectionDateRange />
            <div className="flex flex-wrap items-center gap-2">
              {groupMissing && (
                <Alert variant="destructive" className="w-full">
                  <AlertDescription>That customer group was not found. Pick a group below.</AlertDescription>
                </Alert>
              )}
              <GiveOneCustomerDialog />
              <GiveCoinsFlowDialog cities={cities} maxRows={maxRows} presetGroup={presetGroup} />
            </div>
          </div>
          <StatCards
            items={[
              { label: "Coins given", value: stats.coinsGiven.toLocaleString(), icon: CoinsIcon, hint: "in selected range" },
              { label: "Customers rewarded", value: stats.customersRewarded.toLocaleString(), icon: UserCheckIcon, hint: "received at least one grant" },
              { label: "Grants", value: stats.grants.toLocaleString(), icon: GiftIcon, hint: "one per Give coins action" },
              { label: "Groups", value: stats.groups.toLocaleString(), icon: UsersIcon, hint: "created in range", href: groupsHref },
              { label: "Avg coins per customer", value: stats.avgCoinsPerCustomer.toFixed(1), icon: WalletIcon, hint: "coins per rewarded customer" },
            ]}
          />
        </div>
        <SectionCard
          title="Grant history"
          subtitle="Every coin grant, with the staff member who gave it."
          action={
            <a className="text-sm underline underline-offset-2" href={`/api/wallet/give/export?${exportQuery}`}>
              Export CSV
            </a>
          }
        >
          <GiveHistoryTable {...table} />
        </SectionCard>
      </div>
    );
  },
});
