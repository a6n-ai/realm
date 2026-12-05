import { and, eq } from "drizzle-orm";
import { formatMoney, zonedDateIso } from "@foundry/commons";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { eventLabel } from "@relay/engine/ui/template-status";
import { db } from "@/db/client";
import { orders, walletLedger } from "@/db/schema";
import { parseFilterState, type FacetDef } from "@/components/ds";
import { can } from "@/lib/auth/guards";
import type { CustomerProfile } from "@/lib/customers/customer-record.page-data";
import { requestNow } from "@/lib/dates/request-now";
import { formatDateOnly, formatEpoch } from "@/lib/format/datetime";
import { listCustomerOrderActivities } from "@/lib/orders/orders.service";
import { inOrderStatuses, LIVE } from "@/lib/orders/status";
import { listPayments } from "@/lib/payments/payments-list.service";
import { getReferralInfo } from "@/lib/referrals/referrals.service";
import {
  addressTimeline,
  getCustomerInquiries,
  getCustomerOrders,
  getCustomerPayments,
  inquiryTimeline,
  planAddressTimeline,
  upcomingAddressChanges,
  walletTimeline,
} from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/settings";
import { walletEntryLabel } from "@/lib/wallet/source-labels";
import { customerWalletStats } from "@/lib/wallet/wallet-balances.service";
import { walletLedgerRows, type WalletSortColumn } from "@/lib/wallet/wallet-ledger.service";

type Search = Record<string, string | undefined>;

// Each app gates the tab's own permission before calling these; what a part needs beyond that is checked here.
// The profile carries the internal id: it goes in, never out.

const ACCOUNT_TYPE = { address: "account_address", wallet: "account_wallet", inquiry: "account_inquiry" } as const;

/** The order log across every order of this customer, plus account events (addresses, coins, inquiries). */
export async function customerActivity(profile: CustomerProfile) {
  const [canOrder, canInquiry, canWallet, canFinance] = await Promise.all([
    can({ order: ["read"] }),
    can({ inquiry: ["read"] }),
    can({ wallet: ["read"] }),
    can({ finance: ["read"] }),
  ]);
  const [orderRows, planAddress, inquiryEvents, walletEvents, addressEvents] = await Promise.all([
    canOrder ? listCustomerOrderActivities(profile.id, { finance: canFinance }) : [],
    canOrder ? getCustomerOrders(profile.id, { withPayments: false }).then((o) => planAddressTimeline(profile.id, o)) : [],
    canInquiry ? getCustomerInquiries(profile.id).then(inquiryTimeline) : [],
    canWallet ? walletTimeline(profile.id) : [],
    addressTimeline(profile.id),
  ]);
  const account = [...inquiryEvents, ...walletEvents, ...addressEvents, ...planAddress].sort((a, b) => b.at - a.at);
  return [
    // The log only asks whether someone did it; the staff member's internal id stays here.
    ...orderRows.map(({ orderPublicId, deploymentId, createdBy, ...r }) => ({ ...r, createdBy: createdBy == null ? null : (true as const), order: { publicId: orderPublicId, label: deploymentId } })),
    ...account.map((e) => ({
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

export async function customerReferrals(profile: CustomerProfile) {
  const [canWallet, info, { timezone }] = await Promise.all([can({ wallet: ["read"] }), getReferralInfo(profile.id), getAppSettings()]);
  // Coins are money: gated by the wallet verbs.
  const friends = info.friends.map((f) => ({ ...f, friendCoins: canWallet ? f.friendCoins : null, referrerCoins: canWallet ? f.referrerCoins : null }));
  const earned = canWallet ? info.friends.filter((f) => f.status !== "reversed").reduce((n, f) => n + f.referrerCoins, 0) : null;
  return { referral: { ...info, friends }, timezone, earned };
}

// Imported WordPress lines already end in city + postal code; don't print them twice.
function fullAddress(line: string | null, unit: string | null, city: string | null, postalCode: string | null) {
  const base = unit ? `${unit} – ${line ?? ""}` : (line ?? "");
  const tail = [city, postalCode].filter((p): p is string => !!p && !base.toLowerCase().includes(p.toLowerCase()));
  return [base, ...tail].filter(Boolean).join(", ");
}

/** Every subscription, then where live plans deliver. */
export async function customerOrdersData(profile: CustomerProfile, search: Search) {
  const [canFinance, { timezone }] = await Promise.all([can({ finance: ["read"] }), getAppSettings()]);
  const [all, changes] = await Promise.all([
    getCustomerOrders(profile.id, { withPayments: canFinance }),
    upcomingAddressChanges(profile.id, zonedDateIso(requestNow(), timezone)),
  ]);
  const rows = all.map(({ id: _id, ...o }) => o);
  const activeOnly = search.status === "active";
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

/** What this customer has paid, owes and had refunded; null without finance:read. */
export async function customerPaymentCards(profile: CustomerProfile) {
  if (!(await can({ finance: ["read"] }))) return null;
  const [{ payment, orderCount }, { timezone, currency }] = await Promise.all([getCustomerPayments(profile.id), getAppSettings()]);
  const money = (v: number) => formatMoney(v, currency);
  return [
    { key: "paid" as const, label: "Total paid", value: money(payment.totalPaid), hint: payment.lastPaidAt ? `${payment.paidCount} payments · last ${formatEpoch(payment.lastPaidAt, { mode: "date", timeZone: timezone })}` : "No payments yet" },
    { key: "outstanding" as const, label: "Outstanding", value: money(payment.outstanding.amount), tone: payment.outstanding.amount > 0 ? ("bad" as const) : undefined, hint: payment.outstanding.count ? `${payment.outstanding.count} unpaid or rejected` : "Nothing owed" },
    { key: "refunded" as const, label: "Refunded", value: money(payment.refunded), hint: `${orderCount} orders in total` },
    { key: "delivered" as const, label: "Last tiffin delivered", value: payment.lastDeliveredDate ? formatDateOnly(payment.lastDeliveredDate) : "—", hint: payment.lastDeliveredDate ? "Confirmed delivery" : "No confirmed delivery yet" },
  ];
}

/** Every payment across the customer's orders; null without finance:read. */
export async function customerPaymentTable(profile: CustomerProfile, search: Search) {
  if (!(await can({ finance: ["read"] }))) return null;
  // The customer tab has no date picker, so it lists every payment.
  return listPayments(search, { where: eq(orders.userId, profile.id), allTime: true });
}

/** Coin figures; null without wallet:read (memos and who gave coins are the Wallet section's data). */
export async function customerWalletCards(profile: CustomerProfile) {
  if (!(await can({ wallet: ["read"] }))) return null;
  const [s, { currency, timezone }] = await Promise.all([customerWalletStats(profile.id), getAppSettings()]);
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

const SORTABLE = ["time", "event", "source", "coins", "order", "memo"] as const satisfies readonly WalletSortColumn[];

/** Every ledger row behind the balance; null without wallet:read. */
export async function customerWalletRows(profile: CustomerProfile, search: Search) {
  if (!(await can({ wallet: ["read"] }))) return null;
  const { timezone } = await getAppSettings();
  const sort: SortState<(typeof SORTABLE)[number]> = parseSort(search, [...SORTABLE], { column: "time", dir: "desc" });
  const direction = search.direction === "credit" || search.direction === "debit" ? search.direction : undefined;
  const facet: FacetDef = { kind: "search", fields: ["memo", "source"] };
  const { page } = parseFilterState([facet], search);
  const [{ rows, total }, sources] = await Promise.all([
    walletLedgerRows({ q: search.q?.trim(), userId: profile.id, sourceType: search.source || undefined, direction, sort, page }),
    db.selectDistinct({ sourceType: walletLedger.sourceType }).from(walletLedger).where(and(eq(walletLedger.userId, profile.id))),
  ]);
  return {
    sources: sources.map((s) => ({ value: s.sourceType, label: walletEntryLabel(s.sourceType) })).sort((x, y) => x.label.localeCompare(y.label)),
    sort,
    total,
    page: page.page,
    size: page.size,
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
