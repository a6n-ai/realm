// Page shaping shared by the Postgres and D1 wallet pages: what each tab sends to the browser, and what it drops.
const LEDGER_KEYS = ["publicId", "direction", "coins", "eventType", "sourceType", "createdAt"] as const;
type LedgerKey = (typeof LEDGER_KEYS)[number];
type PageOf<T> = { items: T[]; page: number; size: number; total: number };

export function shapeCoins<L extends Record<LedgerKey, unknown>>(i: { balance: number; money: number | null; coinWorth: number | null; currency: string; earned: number; spent: number; earnPct: number; ledger: PageOf<L>; filtered: boolean }) {
  const { ledger } = i;
  return {
    hero: { coins: i.balance, money: i.money, currency: i.currency, earned: i.earned, spent: i.spent, earnPct: i.earnPct, coinWorth: i.coinWorth },
    ledger: {
      // The source id is an internal order or user id, and the memo is staff wording: neither is drawn.
      items: ledger.items.map((row) => Object.fromEntries(LEDGER_KEYS.map((k) => [k, row[k]])) as Pick<L, LedgerKey>),
      page: ledger.page,
      size: ledger.size,
      total: ledger.total,
      filtered: i.filtered,
    },
  };
}

type BillPayment = { providerRef: string | null; providerCheckedAt: number | null };

/** The card references stay on the server: the lazy settle uses them after the response. */
export function shapeBills<B extends { payments: BillPayment[] }>(bills: PageOf<B>, currency: string, cardAvailable: boolean) {
  return {
    items: bills.items.map((b) => ({ ...b, payments: b.payments.map(({ providerRef: _ref, providerCheckedAt: _at, ...p }) => p) })),
    page: bills.page,
    size: bills.size,
    total: bills.total,
    currency,
    cardAvailable,
  };
}
