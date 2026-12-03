import { createFileRoute } from "@tanstack/react-router";
import { CoinCapForm } from "@/app/(dashboard)/dashboard/wallet/settings/coin-cap-form";
import { EarnPctForm } from "@/app/(dashboard)/dashboard/wallet/settings/earn-pct-form";
import { CoinRateSettings, WalletCapSettings } from "@/app/(dashboard)/dashboard/wallet/settings/foundry-forms";
import Loading from "@/app/(dashboard)/dashboard/wallet/settings/loading";
import { WalletRedeemCapForm } from "@/app/(dashboard)/dashboard/wallet/settings/wallet-redeem-cap-form";
import { loadWalletSettings } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/settings")({
  loader: () => loadWalletSettings(),
  pendingComponent: Loading,
  component: function WalletSettings() {
    const { latestRate, currency, maxWalletBalance, earnPct, maxCoinPct, maxRedeemPct } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <CoinRateSettings currency={currency} current={latestRate != null ? { valuePerCoin: latestRate } : null} />
        <EarnPctForm current={earnPct} />
        <WalletCapSettings current={maxWalletBalance} />
        <CoinCapForm current={maxCoinPct} />
        <WalletRedeemCapForm current={maxRedeemPct} />
      </div>
    );
  },
});
