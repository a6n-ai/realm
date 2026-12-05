import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseFinancesTab } from "@/components/customer/wallet/finances-tab";
import { MONEY_LEDGER_FACETS } from "@/components/customer/wallet/money-ledger-facets";
import { WALLET_FACETS } from "@/components/customer/wallet/wallet-facets";
import { couponsService } from "@/lib/coupons/coupons.service";
import { requestNow } from "@/lib/dates/request-now";
import { withExplicitDates } from "@/lib/list/default-month";
import { settleStaleOnView } from "@/lib/payments/payment-stripe";
import { stripeMethodAvailable } from "@/lib/payments/stripe";
import { myBillsPage, myCouponsPage, myCouponTotals, myMoneyLedgerPage } from "@/lib/services/customer-finances.service";
import { getCustomerUsage } from "@/lib/services/customer-usage.service";
import { getAppSettings } from "@/lib/settings";
import { displayBalance } from "@/lib/wallet/display-balance";
import { getCoinEarnPct } from "@/lib/wallet/wallet-settings";
import { walletService } from "@/lib/wallet/wallet.service";

// Everything here is read by the given user id; the query values only filter and page it.
type Search = Record<string, string | undefined>;

/** All-time totals; usage is computed server-side from the ledger, never client input. */
export async function walletStatsData(userId: bigint) {
  const { currency } = await getAppSettings();
  return { usage: await getCustomerUsage(userId, 0, requestNow()), currency };
}

export async function coinsTabData(userId: bigint, search: Search) {
  const { currency } = await getAppSettings();
  const { condition, page } = parseFilterState(WALLET_FACETS, await withExplicitDates(search));
  const [balance, { earned, spent }, ledger, earnPct] = await Promise.all([
    displayBalance(userId),
    walletService.earnSpendTotals(userId),
    walletService.ledgerPage(userId, condition, page),
    getCoinEarnPct(),
  ]);
  const [money, coinWorth] = await Promise.all([walletService.moneyValue(balance, currency), walletService.moneyValue(1, currency)]);
  return {
    hero: { coins: balance, money, currency, earned, spent, earnPct, coinWorth },
    ledger: {
      // The source id is an internal order or user id, and the memo is staff wording: neither is drawn.
      items: ledger.items.map(({ publicId, direction, coins, eventType, sourceType, createdAt }) => ({ publicId, direction, coins, eventType, sourceType, createdAt })),
      page: ledger.page,
      size: ledger.size,
      total: ledger.total,
      filtered: condition != null,
    },
  };
}

export async function couponsTabData(userId: bigint, search: Search) {
  const { currency } = await getAppSettings();
  const { page } = parseFilterState([], search);
  // Live catalog coupons (not user-owned) plus the customer's own uses and savings.
  const [available, totals, history] = await Promise.all([couponsService.listAvailable(userId), myCouponTotals(userId), myCouponsPage(userId, page)]);
  return { currency, available, saved: totals.saved, history: { items: history.items, page: history.page, size: history.size, total: history.total } };
}

/** `settle` is the lazy card status check (no cron): run it after the response. It needs the references the page does not send. */
export async function billsTabData(userId: bigint, search: Search) {
  const { currency } = await getAppSettings();
  const bills = await myBillsPage(userId, parseFilterState([], search).page);
  const payments = bills.items.flatMap((b) => b.payments);
  return {
    data: {
      items: bills.items.map((b) => ({ ...b, payments: b.payments.map(({ providerRef: _ref, providerCheckedAt: _at, ...p }) => p) })),
      page: bills.page,
      size: bills.size,
      total: bills.total,
      currency,
      cardAvailable: await stripeMethodAvailable(),
    },
    settle: () => settleStaleOnView(payments),
  };
}

export async function transactionsTabData(userId: bigint, search: Search) {
  const { currency } = await getAppSettings();
  const { condition, page } = parseFilterState(MONEY_LEDGER_FACETS, await withExplicitDates(search));
  const ledger = await myMoneyLedgerPage(userId, condition, page);
  return { items: ledger.items, page: ledger.page, size: ledger.size, total: ledger.total, currency, filtered: condition != null };
}

async function tabData(userId: bigint, search: Search) {
  const tab = parseFinancesTab(search.tab);
  if (tab === "coupons") return { data: { tab, coupons: await couponsTabData(userId, search) } };
  if (tab === "transactions") return { data: { tab, transactions: await transactionsTabData(userId, search) } };
  if (tab === "bills") {
    const { data, settle } = await billsTabData(userId, search);
    return { data: { tab, bills: data }, settle };
  }
  return { data: { tab, ...(await coinsTabData(userId, search)) } };
}

/** The whole page: the totals above the tabs, and the open tab only. */
export async function walletPageData(userId: bigint, search: Search) {
  const [stats, { data, settle }] = await Promise.all([walletStatsData(userId), tabData(userId, search)]);
  return { data: { stats, ...data }, settle };
}
