import { CoinRateForm, WalletCapForm } from "@foundry/crm";
import { walletErrorText } from "@/lib/wallet/error-text";
import type { walletCoinRatePageData } from "@/lib/wallet/wallet.page-data";
import { saveCoinRateAction, saveWalletCapAction } from "../actions";

export function CoinRateView({ currency, current, maxWalletBalance }: Awaited<ReturnType<typeof walletCoinRatePageData>>) {
  return (
    <div className="grid gap-6">
      <CoinRateForm currency={currency} current={current} onSave={saveCoinRateAction} errorText={walletErrorText} />
      <WalletCapForm current={maxWalletBalance} onSave={saveWalletCapAction} errorText={walletErrorText} />
    </div>
  );
}
