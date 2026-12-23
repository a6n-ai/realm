import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/wallet/referrals/loading";
import { ReferralForm } from "@/app/(dashboard)/dashboard/wallet/referrals/referral-form";
import { ReferralsTable } from "@/app/(dashboard)/dashboard/wallet/referrals/referrals-table";
import { StatCards } from "@/components/dashboard/stat-cards";
import { SectionCard } from "@/components/ds";
import { loadReferrals } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/referrals")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadReferrals({ data: deps.search }),
  pendingComponent: Loading,
  component: function Referrals() {
    const { settings, stats, ...table } = Route.useLoaderData();
    const off = settings.referrerValue <= 0 && settings.friendValue <= 0;
    const pct = settings.mode === "pct";
    return (
      <div className="grid grid-cols-1 gap-6">
        <StatCards
          items={[
            { label: "Rewards", value: off ? "Off" : `${settings.referrerValue}${pct ? "%" : ""} · ${settings.friendValue}${pct ? "%" : ""}`, hint: pct ? "% of first order: referrer · friend" : "Coins: referrer · friend" },
            { label: "Referrals", value: stats.total.toLocaleString(), href: "/dashboard/wallet/referrals" },
            { label: "Rewarded", value: stats.rewarded.toLocaleString(), hint: `${stats.waiting.toLocaleString()} waiting on a first order`, href: "/dashboard/wallet/referrals?status=rewarded" },
            { label: "Coins to referrers", value: stats.referrerCoins.toLocaleString() },
            { label: "Coins to friends", value: stats.friendCoins.toLocaleString() },
          ]}
        />
        <ReferralForm current={settings} />
        <SectionCard title="Referrals" subtitle="Who referred whom, and what each side was paid.">
          <ReferralsTable {...table} />
        </SectionCard>
      </div>
    );
  },
});
