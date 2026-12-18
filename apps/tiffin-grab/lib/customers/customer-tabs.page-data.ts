import { and, eq } from "drizzle-orm";
import { zonedDateIso } from "@foundry/commons";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { db } from "@/db/client";
import { orders, walletLedger } from "@/db/schema";
import { parseFilterState, type FacetDef } from "@/components/ds";
import { can } from "@/lib/auth/guards";
import type { CustomerProfile } from "@/lib/customers/customer-record.page-data";
import { requestNow } from "@/lib/dates/request-now";
import { listCustomerOrderActivities } from "@/lib/orders/orders.service";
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
import { getAppSettings } from "@/lib/wire/settings.d1";
import { shapeActivity, shapeOrdersData, shapePaymentCards, shapeReferrals, shapeWalletCards, shapeWalletRows } from "./customer-tabs.shape";
import { customerWalletStats } from "@/lib/wallet/wallet-balances.service";
import { walletLedgerRows, type WalletSortColumn } from "@/lib/wallet/wallet-ledger.service";

type Search = Record<string, string | undefined>;

// The caller gates the tab's own permission; what a part needs beyond that is checked here. The profile carries the
// internal id: it goes in, never out.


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
  return shapeActivity(orderRows, [...inquiryEvents, ...walletEvents, ...addressEvents, ...planAddress]);
}

export async function customerReferrals(profile: CustomerProfile) {
  const [canWallet, info, { timezone }] = await Promise.all([can({ wallet: ["read"] }), getReferralInfo(profile.id), getAppSettings()]);
  return { ...shapeReferrals(info, canWallet), timezone };
}

export async function customerOrdersData(profile: CustomerProfile, search: Search) {
  const [canFinance, { timezone }] = await Promise.all([can({ finance: ["read"] }), getAppSettings()]);
  const [all, changes] = await Promise.all([
    getCustomerOrders(profile.id, { withPayments: canFinance }),
    upcomingAddressChanges(profile.id, zonedDateIso(requestNow(), timezone)),
  ]);
  return shapeOrdersData(all, changes, search.status);
}

/** What this customer has paid, owes and had refunded; null without finance:read. */
export async function customerPaymentCards(profile: CustomerProfile) {
  if (!(await can({ finance: ["read"] }))) return null;
  const [{ payment, orderCount }, settings] = await Promise.all([getCustomerPayments(profile.id), getAppSettings()]);
  return shapePaymentCards(payment, orderCount, settings);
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
  const [stats, settings] = await Promise.all([customerWalletStats(profile.id), getAppSettings()]);
  return shapeWalletCards(stats, settings);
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
  const shaped = shapeWalletRows(rows, sources, timezone);
  return { sources: shaped.sources, sort, total, page: page.page, size: page.size, rows: shaped.rows };
}
