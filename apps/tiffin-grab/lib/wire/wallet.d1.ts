// The wallet as the app calls it: PG names and argument order, with the db and the signed-in caller bound here. A customer reads their own
// coins; staff read a customer's only with wallet:read and only for a client they can see. Staff lists need wallet:read, rate and limit
// changes wallet:manage, coin adjustments wallet:give. The money paths (award, spend, reserve, reverse) are not here: they run inside orders
// and payments with their own seams.
import { AuthError } from "@foundry/commons";
import type { Condition } from "@foundry/commons/model/condition";
import type { PageRequest } from "@foundry/commons/util/pagination";
import { db } from "@/db/d1/client";
import { requirePermission } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { assertCustomerVisible } from "@/lib/tenant/customer-scope.d1";
import * as w from "@/lib/wallet/wallet.d1";
import * as balances from "@/lib/wallet/wallet-balances.service.d1";
import * as ledger from "@/lib/wallet/wallet-ledger.service.d1";
import * as settings from "@/lib/wallet/wallet-settings.d1";

export { type BalanceFilter, type BalanceSortColumn } from "@/lib/wallet/wallet-balances.service.d1";
export { type WalletSortColumn } from "@/lib/wallet/wallet-ledger.service.d1";
type Unused = unknown;

async function signedIn() {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return session;
}
/** The customer themself, or staff with `wallet:read` for a customer of a client they see. */
async function mine(userId: string): Promise<void> {
  const session = await signedIn();
  if (session.user.id === userId) return;
  await requirePermission({ wallet: ["read"] });
  await assertCustomerVisible(db, userId, await resolveSessionVisibleOrgIds(session));
}
async function staff(perm: Parameters<typeof requirePermission>[0]) {
  await requirePermission(perm);
  const session = await signedIn();
  return { id: session.user.id, visible: await resolveSessionVisibleOrgIds(session) };
}

export const walletService = {
  balance: async (userId: string) => (await mine(userId), w.balance(db, userId)),
  earnSpendTotals: async (userId: string) => (await mine(userId), w.earnSpendTotals(db, userId)),
  ledgerPage: async (userId: string, condition: Condition | undefined, page: PageRequest) => (await mine(userId), w.ledgerPage(db, userId, condition, page)),
  // The rate is shown at checkout and in the referral offer, so it is not gated.
  moneyValue: (coins: number, currency: string) => w.moneyValue(db, coins, currency),
  activeRate: (currency: string) => w.activeRate(db, currency),
  /** `coins` is signed: positive gives, negative takes back. The actor is the session. */
  adjust: async (a: { userId: string; coins: number; memo: string; actorId?: Unused; sourceId?: string }) => {
    const who = await staff({ wallet: ["give"] });
    return w.adjustCoins(db, who.visible, { userId: a.userId, delta: a.coins, memo: a.memo, sourceId: a.sourceId }, who.id);
  },
};

export async function walletLedgerStats(range?: { from: number; to: number }) {
  return ledger.walletLedgerStats(db, (await staff({ wallet: ["read"] })).visible, range);
}
export async function walletLedgerRows(args: Parameters<typeof ledger.walletLedgerRows>[2]) {
  return ledger.walletLedgerRows(db, (await staff({ wallet: ["read"] })).visible, args);
}
export async function walletBalanceStats(range: Parameters<typeof balances.walletBalanceStats>[2]) {
  return balances.walletBalanceStats(db, (await staff({ wallet: ["read"] })).visible, range);
}
export async function listWalletBalances(args: Parameters<typeof balances.listWalletBalances>[2]) {
  return balances.listWalletBalances(db, (await staff({ wallet: ["read"] })).visible, args);
}
export async function customerWalletStats(userId: string) {
  return balances.customerWalletStats(db, userId, (await staff({ wallet: ["read"] })).visible);
}
export async function latestCoinRateValue() {
  await requirePermission({ wallet: ["read"] });
  return balances.latestCoinRateValue(db);
}
export const currentRate = () => balances.currentRate(db);
export async function saveCoinRate(currency: string, valuePerCoin: number) {
  await requirePermission({ wallet: ["manage"] });
  // shortcut: no coin-rate cache to evict yet (the PG cache is not ported); rates read fresh. Add the eviction when a cache goes in front.
  await balances.saveCoinRate(db, currency, valuePerCoin);
}

// Limits are read by checkout and the wizard (customers see the cap), so the getters are open; the setters are staff-only.
export const getMaxWalletBalance = () => settings.getMaxWalletBalance(db);
export const getMaxCoinRedeemPctOfBalance = () => settings.getMaxCoinRedeemPctOfBalance(db);
export const getMaxCoinPctOfSubtotal = () => settings.getMaxCoinPctOfSubtotal(db);
export const getCoinEarnPct = () => settings.getCoinEarnPct(db);
async function manage<T>(run: (actorId: string) => Promise<T>) {
  return run((await staff({ wallet: ["manage"] })).id);
}
export const setMaxWalletBalance = (cap: number | null) => manage((id) => settings.setMaxWalletBalance(db, cap, id));
export const setMaxCoinRedeemPctOfBalance = (pct: number | null) => manage((id) => settings.setMaxCoinRedeemPctOfBalance(db, pct, id));
export const setMaxCoinPctOfSubtotal = (pct: number | null) => manage((id) => settings.setMaxCoinPctOfSubtotal(db, pct, id));
export const setCoinEarnPct = (pct: number) => manage((id) => settings.setCoinEarnPct(db, pct, id));
