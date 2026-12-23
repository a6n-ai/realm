import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseFinancesTab } from "@/components/customer/wallet/finances-tab";
import { MONEY_LEDGER_FACETS } from "@/components/customer/wallet/money-ledger-facets";
import { WALLET_FACETS } from "@/components/customer/wallet/wallet-facets";
import type { Db } from "@/db/d1/client";
import { listAvailableCoupons } from "@/lib/coupons/coupons.service.d1";
import { requestNow } from "@/lib/dates/request-now";
import { withExplicitDatesD1 } from "@/lib/list/default-month.d1";
import { settleStaleOnView } from "@/lib/payments/payment-stripe.d1";
import { stripeMethodAvailable } from "@/lib/payments/stripe.d1";
import { myBillsPage, myCouponsPage, myCouponTotals, myMoneyLedgerPage } from "@/lib/services/customer-finances.service.d1";
import { getCustomerUsage } from "@/lib/services/customer-usage.service.d1";
import { getAppSettingsD1, getDiscountPolicyD1 } from "@/lib/settings/settings.d1";
import { getCoinEarnPct } from "@/lib/wallet/wallet-settings.d1";
import { balance, earnSpendTotals, ledgerPage, moneyValue } from "@/lib/wallet/wallet.d1";
import { shapeBills, shapeCoins } from "./wallet.shape";

// Everything here is read by the given user id; the query values only filter and page it.
type Search = Record<string, string | undefined>;

/** All-time totals; usage is computed server-side from the ledger, never client input. */
export async function walletStatsDataD1(db: Db, userId: string) {
  const { currency, timezone } = await getAppSettingsD1(db);
  return { usage: await getCustomerUsage(db, userId, 0, requestNow(), timezone), currency };
}

export async function coinsTabDataD1(db: Db, userId: string, search: Search) {
  const { currency, timezone } = await getAppSettingsD1(db);
  const { condition, page } = parseFilterState(WALLET_FACETS, withExplicitDatesD1(search, timezone));
  const [bal, { earned, spent }, ledger, earnPct, coinWorth] = await Promise.all([
    balance(db, userId),
    earnSpendTotals(db, userId),
    ledgerPage(db, userId, condition, page),
    getCoinEarnPct(db),
    moneyValue(db, 1, currency),
  ]);
  return shapeCoins({ balance: bal, money: await moneyValue(db, bal, currency), coinWorth, currency, earned, spent, earnPct, ledger, filtered: condition != null });
}

export async function couponsTabDataD1(db: Db, userId: string, search: Search) {
  const { currency } = await getAppSettingsD1(db);
  const { page } = parseFilterState([], search);
  const [available, totals, history] = await Promise.all([
    listAvailableCoupons(db, { discountPolicy: () => getDiscountPolicyD1(db) }, userId),
    myCouponTotals(db, userId),
    myCouponsPage(db, userId, page),
  ]);
  return { currency, available, saved: totals.saved, history: { items: history.items, page: history.page, size: history.size, total: history.total } };
}

/** `settle` is the lazy card status check (no cron): run it after the response. It needs the references the page does not send. */
export async function billsTabDataD1(db: Db, userId: string, search: Search) {
  const { currency } = await getAppSettingsD1(db);
  const bills = await myBillsPage(db, userId, parseFilterState([], search).page);
  const payments = bills.items.flatMap((b) => b.payments).map((p) => ({ ...p, id: p.publicId }));
  return { data: shapeBills(bills, currency, await stripeMethodAvailable()), settle: () => settleStaleOnView(payments) };
}

export async function transactionsTabDataD1(db: Db, userId: string, search: Search) {
  const { currency, timezone } = await getAppSettingsD1(db);
  const { condition, page } = parseFilterState(MONEY_LEDGER_FACETS, withExplicitDatesD1(search, timezone));
  const ledger = await myMoneyLedgerPage(db, userId, condition, page);
  return { items: ledger.items, page: ledger.page, size: ledger.size, total: ledger.total, currency, filtered: condition != null };
}

async function tabData(db: Db, userId: string, search: Search) {
  const tab = parseFinancesTab(search.tab);
  if (tab === "coupons") return { data: { tab, coupons: await couponsTabDataD1(db, userId, search) } };
  if (tab === "transactions") return { data: { tab, transactions: await transactionsTabDataD1(db, userId, search) } };
  if (tab === "bills") {
    const { data, settle } = await billsTabDataD1(db, userId, search);
    return { data: { tab, bills: data }, settle };
  }
  return { data: { tab, ...(await coinsTabDataD1(db, userId, search)) } };
}

export async function walletPageDataD1(db: Db, userId: string, search: Search) {
  const [stats, { data, settle }] = await Promise.all([walletStatsDataD1(db, userId), tabData(db, userId, search)]);
  return { data: { stats, ...data }, settle };
}
