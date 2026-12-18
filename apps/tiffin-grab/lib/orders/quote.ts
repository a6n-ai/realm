import type { CatalogSnapshot } from "@/lib/catalog/types";
import type { PricingSelections } from "@/lib/pricing";
import { quoteTrial } from "@/lib/trial/quote";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getMaxCoinPctOfSubtotal, getMaxCoinRedeemPctOfBalance } from "@/lib/wallet/wallet-settings";
import { walletService } from "@/lib/wallet/wallet.service";
import { priceCartWith } from "./quote-core";

export const priceCart = (snapshot: CatalogSnapshot, selections: PricingSelections) => priceCartWith(quoteTrial, snapshot, selections);
export { coinQuote, type CoinConfig } from "./coin-quote";
import type { CoinConfig } from "./coin-quote";

export async function loadCoinConfig(currency?: string): Promise<CoinConfig> {
  const cur = currency ?? (await getAppSettings()).currency;
  const [rate, maxPct, maxRedeemPctOfBalance] = await Promise.all([walletService.activeRate(cur), getMaxCoinPctOfSubtotal(), getMaxCoinRedeemPctOfBalance()]);
  return { rate, maxPct, maxRedeemPctOfBalance };
}
