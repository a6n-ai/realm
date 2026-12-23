import type { Db } from "@/db/d1/client";
import { activeCoinRateD1 } from "@/lib/referrals/offer.d1";
import { getReferralSettingsD1 } from "@/lib/settings/config.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getReferralSummary } from "@/lib/referrals/referrals.service.d1";
import { balance, moneyValue } from "@/lib/wallet/wallet.d1";

export async function referPageDataD1(db: Db, userId: string) {
  const { currency } = await getAppSettingsD1(db);
  const [summary, coins, rate] = await Promise.all([
    getReferralSettingsD1(db).then((cfg) => getReferralSummary(db, userId, cfg)),
    balance(db, userId),
    activeCoinRateD1(db, currency),
  ]);
  return { summary, wallet: { coins, dollars: await moneyValue(db, coins, currency) }, rate };
}
