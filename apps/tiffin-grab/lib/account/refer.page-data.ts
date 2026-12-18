import { activeCoinRate } from "@/lib/referrals/offer";
import { getReferralSummary } from "@/lib/referrals/referrals.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { displayBalance } from "@/lib/wallet/display-balance";
import { walletService } from "@/lib/wallet/wallet.service";

export async function referPageData(userId: bigint) {
  const [summary, coins, { currency }] = await Promise.all([getReferralSummary(userId), displayBalance(userId), getAppSettings()]);
  const [dollars, rate] = await Promise.all([walletService.moneyValue(coins, currency), activeCoinRate(currency)]);
  return { summary, wallet: { coins, dollars }, rate };
}
