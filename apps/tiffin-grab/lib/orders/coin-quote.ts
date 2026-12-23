import { capRedemption } from "@foundry/wallet";
import { coinLimits, quoteCoinCap } from "@/lib/pricing/coin-cap";

export type CoinConfig = { rate: number; maxPct: number | null; maxRedeemPctOfBalance: number | null };

/** The cap and clamp every coin path shares; callers keep their own refuse/clamp policy. */
export function coinQuote(cfg: CoinConfig, args: { balance: number; postCatalog: number; remaining: number }) {
  const { balance, postCatalog, remaining } = args;
  const { rate, maxPct, maxRedeemPctOfBalance } = cfg;
  const cap = quoteCoinCap({ subtotal: postCatalog, remaining, balance, rate, maxPct, maxRedeemPctOfBalance });
  const { pctCap, walletPctCap } = coinLimits({ subtotal: postCatalog, balance, maxPct, maxRedeemPctOfBalance });
  return { ...cfg, cap, pctCap, walletPctCap, redeem: (want: number) => capRedemption(want, rate, Math.min(remaining, pctCap)) };
}
