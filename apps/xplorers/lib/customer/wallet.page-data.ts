import { parseFinancesTab } from "@/components/customer/wallet/finances-tab";
import { getAppClock } from "@/lib/services/app-settings.service";
import { myMoneyLedgerPage, myPaymentsPage } from "@/lib/services/customer-finances.service";
import { walletService, type FamilyWallet } from "@/lib/services/wallet.service";

type Payment = { publicId: string; status: string; method: string; amount: string; currency: string; reference: string | null; createdAt: number; sessionTitle: string };
type Transaction = { publicId: string; type: string; direction: string; amount: string; currency: string; memo: string | null; createdAt: number };
export type WalletData =
  | { tab: "coins"; timezone: string; coins: FamilyWallet | null }
  | { tab: "payments"; timezone: string; payments: Payment[] }
  | { tab: "transactions"; timezone: string; transactions: Transaction[] };

const PAGE = { page: 0, size: 50 };

/** Only the open tab's data is read. */
export async function walletPageData(userPublicId: string, userId: bigint, rawTab: string | undefined): Promise<WalletData> {
  const tab = parseFinancesTab(rawTab);
  const { timezone } = await getAppClock();
  if (tab === "coins") return { tab, timezone, coins: await walletService.coinsForFamily(userPublicId, 40) };
  if (tab === "payments") {
    const { items } = await myPaymentsPage(userId, PAGE);
    return {
      tab,
      timezone,
      payments: items.map((p) => ({ publicId: p.publicId, status: p.status, method: p.method, amount: p.amount, currency: p.currency, reference: p.reference, createdAt: p.createdAt, sessionTitle: p.sessionTitle })),
    };
  }
  const { items } = await myMoneyLedgerPage(userId, PAGE);
  return {
    tab,
    timezone,
    transactions: items.map((r) => ({ publicId: r.publicId, type: r.type, direction: r.direction, amount: r.amount, currency: r.currency, memo: r.memo, createdAt: r.createdAt })),
  };
}
