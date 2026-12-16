import { formatMoney } from "@foundry/commons";
import { eventLabel } from "@relay/engine/ui/template-status";
import { formatDateOnly, formatEpoch } from "@/lib/format/datetime";
import { inOrderStatuses, LIVE } from "@/lib/orders/status";
import { walletEntryLabel } from "@/lib/wallet/source-labels";

const ACCOUNT_TYPE = { address: "account_address", wallet: "account_wallet", inquiry: "account_inquiry" } as const;

/** Order log rows plus account events (addresses, coins, inquiries), newest account events merged in after the order rows. */
export function shapeActivity<O extends { orderPublicId: string; deploymentId: string; createdBy: unknown }>(
  orderRows: O[],
  account: { id: string; kind: keyof typeof ACCOUNT_TYPE; label: string; at: number }[],
) {
  const sorted = [...account].sort((a, b) => b.at - a.at);
  return [
    // The log only asks whether someone did it; the staff member's internal id stays here.
    ...orderRows.map(({ orderPublicId, deploymentId, createdBy, ...r }) => ({ ...r, createdBy: createdBy == null ? null : (true as const), order: { publicId: orderPublicId, label: deploymentId } })),
    ...sorted.map((e) => ({
      publicId: e.id,
      type: ACCOUNT_TYPE[e.kind],
      note: e.label,
      fromStatus: null,
      toStatus: null,
      createdAt: e.at,
      createdBy: null,
      actorName: null,
      actorEmail: null,
      actorRole: null,
      noActor: true,
    })),
  ];
}

type ReferralFriend = { status: string; friendCoins: number; referrerCoins: number };

/** Coins are money: gated by the wallet verbs. */
export function shapeReferrals<I extends { friends: ReferralFriend[] }>(info: I, canWallet: boolean) {
  const friends = info.friends.map((f) => ({ ...f, friendCoins: canWallet ? f.friendCoins : null, referrerCoins: canWallet ? f.referrerCoins : null }));
  const earned = canWallet ? info.friends.filter((f) => f.status !== "reversed").reduce((n, f) => n + f.referrerCoins, 0) : null;
  return { referral: { ...info, friends }, earned };
}

// Imported WordPress lines already end in city + postal code; don't print them twice.
function fullAddress(line: string | null, unit: string | null, city: string | null, postalCode: string | null) {
  const base = unit ? `${unit} – ${line ?? ""}` : (line ?? "");
  const tail = [city, postalCode].filter((p): p is string => !!p && !base.toLowerCase().includes(p.toLowerCase()));
  return [base, ...tail].filter(Boolean).join(", ");
}

type OrderRow = {
  id: unknown;
  status: string;
  publicId: string;
  deploymentId: string;
  addressLine: string | null;
  addressUnit: string | null;
  city: string | null;
  postalCode: string | null;
  deliveryInstructions: string | null;
};
type AddressChange = {
  deliveryPublicId: string;
  deliveryDate: string;
  orderPublicId: string;
  deploymentId: string;
  fullName: string | null;
  addressLine: string | null;
  city: string | null;
  postalCode: string | null;
  orderLine: string | null;
  orderUnit: string | null;
  orderCity: string | null;
  orderPostalCode: string | null;
};

export function shapeOrdersData<R extends OrderRow>(all: R[], changes: AddressChange[], status: string | undefined) {
  const rows = all.map(({ id: _id, ...o }) => o);
  const activeOnly = status === "active";
  return {
    activeOnly,
    orders: activeOnly ? rows.filter((o) => o.status === "active") : rows,
    live: rows
      .filter((o) => inOrderStatuses(LIVE, o.status))
      .map((o) => ({ publicId: o.publicId, deploymentId: o.deploymentId, address: fullAddress(o.addressLine, o.addressUnit, o.city, o.postalCode), instructions: o.deliveryInstructions })),
    changes: changes.map((c) => ({
      deliveryPublicId: c.deliveryPublicId,
      day: formatDateOnly(c.deliveryDate, { mode: "short" }),
      orderPublicId: c.orderPublicId,
      deploymentId: c.deploymentId,
      fullName: c.fullName,
      address: fullAddress(c.addressLine, null, c.city, c.postalCode),
      insteadOf: fullAddress(c.orderLine, c.orderUnit, c.orderCity, c.orderPostalCode),
    })),
  };
}

type Payment = {
  totalPaid: number;
  lastPaidAt: number | null;
  paidCount: number;
  outstanding: { amount: number; count: number };
  refunded: number;
  lastDeliveredDate: string | null;
};

export function shapePaymentCards(payment: Payment, orderCount: number, settings: { timezone: string; currency: string }) {
  const money = (v: number) => formatMoney(v, settings.currency);
  return [
    { key: "paid" as const, label: "Total paid", value: money(payment.totalPaid), hint: payment.lastPaidAt ? `${payment.paidCount} payments · last ${formatEpoch(payment.lastPaidAt, { mode: "date", timeZone: settings.timezone })}` : "No payments yet" },
    { key: "outstanding" as const, label: "Outstanding", value: money(payment.outstanding.amount), tone: payment.outstanding.amount > 0 ? ("bad" as const) : undefined, hint: payment.outstanding.count ? `${payment.outstanding.count} unpaid or rejected` : "Nothing owed" },
    { key: "refunded" as const, label: "Refunded", value: money(payment.refunded), hint: `${orderCount} orders in total` },
    { key: "delivered" as const, label: "Last tiffin delivered", value: payment.lastDeliveredDate ? formatDateOnly(payment.lastDeliveredDate) : "—", hint: payment.lastDeliveredDate ? "Confirmed delivery" : "No confirmed delivery yet" },
  ];
}

type WalletStats = { rate: number | null; balance: number; redeemed: number; value: number | null; earned: number; last: number | null };

export function shapeWalletCards(s: WalletStats, settings: { timezone: string; currency: string }) {
  const { currency, timezone } = settings;
  const usd = (coins: number) => (s.rate == null ? null : formatMoney(coins * s.rate, currency));
  return [
    { key: "balance" as const, label: "Balance", value: s.balance.toLocaleString(), hint: usd(s.balance) ? `≈ ${usd(s.balance)}` : "coins held now" },
    { key: "redeemed" as const, label: "Coins redeemed", value: s.redeemed.toLocaleString(), hint: usd(s.redeemed) ? `${usd(s.redeemed)} redeemed` : "lifetime" },
    { key: "value" as const, label: "Value", value: s.value == null ? "—" : formatMoney(s.value, currency), hint: "balance at the current coin rate" },
    { key: "earned" as const, label: "Coins earned", value: s.earned.toLocaleString(), hint: usd(s.earned) ? `${usd(s.earned)} earned` : "lifetime" },
    // The wallet has no coin expiry (reserved_until only releases checkout holds), so this card shows recency instead.
    { key: "last" as const, label: "Last activity", value: s.last ? formatEpoch(s.last, { mode: "date", timeZone: timezone }) : "—", hint: "most recent ledger entry" },
  ];
}

type LedgerRow = {
  publicId: string;
  createdAt: number;
  direction: "credit" | "debit";
  eventType: string | null;
  sourceType: string;
  coins: number;
  memo: string | null;
  orderPublicId: string | null;
  groupName: string | null;
  groupPublicId: string | null;
  actorName: string | null;
};

export function shapeWalletRows(rows: LedgerRow[], sources: { sourceType: string }[], timezone: string) {
  return {
    sources: sources.map((s) => ({ value: s.sourceType, label: walletEntryLabel(s.sourceType) })).sort((x, y) => x.label.localeCompare(y.label)),
    rows: rows.map((r) => ({
      publicId: r.publicId,
      when: formatEpoch(r.createdAt, { mode: "datetime", timeZone: timezone }),
      direction: r.direction,
      eventLabel: r.eventType ? eventLabel(r.eventType) : null,
      sourceLabel: walletEntryLabel(r.sourceType),
      coins: r.coins,
      memo: r.memo,
      orderLabel: r.orderPublicId,
      orderHref: r.orderPublicId ? `/dashboard/orders/${r.orderPublicId}` : null,
      groupName: r.groupName,
      groupHref: r.groupPublicId ? `/dashboard/customer-groups/${r.groupPublicId}` : null,
      givenBy: r.actorName,
    })),
  };
}
