import { and, eq } from "drizzle-orm";
import { zonedDateIso } from "@foundry/commons";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { parseFilterState, type FacetDef } from "@/components/ds";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { can, requirePermission } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { requestNow } from "@/lib/dates/request-now";
import { listCustomerOrderActivities } from "@/lib/orders/orders.service.d1";
import { listPayments } from "@/lib/payments/payments-list.service.d1";
import { getReferralInfo } from "@/lib/referrals/referrals.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import type { WalletSortColumn } from "@/lib/wallet/wallet-ledger.service.d1";
import { customerWalletStats, walletLedgerRows } from "@/lib/wire/wallet.d1";
import {
  addressTimeline,
  getCustomerInquiries,
  getCustomerOrders,
  getCustomerPayments,
  inquiryTimeline,
  planAddressTimeline,
  upcomingAddressChanges,
  walletTimeline,
} from "@/lib/wire/customers.d1";
import type { CustomerProfileD1 } from "./customer-record.page-data.d1";
import { shapeActivity, shapeOrdersData, shapePaymentCards, shapeReferrals, shapeWalletCards, shapeWalletRows } from "./customer-tabs.shape";

type Search = Record<string, string | undefined>;

async function staffVisible(perm: Parameters<typeof requirePermission>[0]) {
  await requirePermission(perm);
  const session = await getSession();
  return resolveSessionVisibleOrgIds(session!);
}

// The caller gates the tab's own permission; what a part needs beyond that is checked here. The profile carries the internal id.

/** The order log across every order of this customer, plus account events (addresses, coins, inquiries). */
export async function customerActivityD1(db: Db, profile: CustomerProfileD1) {
  const [canOrder, canInquiry, canWallet, canFinance] = await Promise.all([
    can({ order: ["read"] }),
    can({ inquiry: ["read"] }),
    can({ wallet: ["read"] }),
    can({ finance: ["read"] }),
  ]);
  const [orderRows, planAddress, inquiryEvents, walletEvents, addressEvents] = await Promise.all([
    canOrder ? listCustomerOrderActivities(db, profile.id, { finance: canFinance }, await staffVisible({ order: ["read"] })) : [],
    canOrder ? getCustomerOrders(profile.id, { withPayments: false }).then((o) => planAddressTimeline(profile.id, o)) : [],
    canInquiry ? getCustomerInquiries(profile.id).then(inquiryTimeline) : [],
    canWallet ? walletTimeline(profile.id) : [],
    addressTimeline(profile.id),
  ]);
  return shapeActivity(orderRows, [...inquiryEvents, ...walletEvents, ...addressEvents, ...planAddress]);
}

export async function customerReferralsD1(db: Db, profile: CustomerProfileD1) {
  const canWallet = await can({ wallet: ["read"] });
  const [info, { timezone }] = await Promise.all([getReferralInfo(db, await staffVisible({ customer: ["read"] }), profile.id), getAppSettingsD1(db)]);
  return { ...shapeReferrals(info, canWallet), timezone };
}

export async function customerOrdersDataD1(db: Db, profile: CustomerProfileD1, search: Search) {
  const [canFinance, { timezone }] = await Promise.all([can({ finance: ["read"] }), getAppSettingsD1(db)]);
  const [all, changes] = await Promise.all([
    getCustomerOrders(profile.id, { withPayments: canFinance }),
    upcomingAddressChanges(profile.id, zonedDateIso(requestNow(), timezone)),
  ]);
  return shapeOrdersData(all, changes, search.status);
}

/** What this customer has paid, owes and had refunded; null without finance:read. */
export async function customerPaymentCardsD1(db: Db, profile: CustomerProfileD1) {
  if (!(await can({ finance: ["read"] }))) return null;
  const [{ payment, orderCount }, settings] = await Promise.all([getCustomerPayments(profile.id), getAppSettingsD1(db)]);
  return shapePaymentCards(payment, orderCount, settings);
}

/** Every payment across the customer's orders; null without finance:read. */
export async function customerPaymentTableD1(db: Db, profile: CustomerProfileD1, search: Search) {
  if (!(await can({ finance: ["read"] }))) return null;
  const { timezone } = await getAppSettingsD1(db);
  // The customer tab has no date picker, so it lists every payment.
  return listPayments(db, await staffVisible({ finance: ["read"] }), search, { where: eq(s.orders.userId, profile.id), allTime: true, timezone });
}

/** Coin figures; null without wallet:read (memos and who gave coins are the Wallet section's data). */
export async function customerWalletCardsD1(db: Db, profile: CustomerProfileD1) {
  if (!(await can({ wallet: ["read"] }))) return null;
  const [stats, settings] = await Promise.all([customerWalletStats(profile.id), getAppSettingsD1(db)]);
  return shapeWalletCards(stats, settings);
}

const SORTABLE = ["time", "event", "source", "coins", "order", "memo"] as const satisfies readonly WalletSortColumn[];

/** Every ledger row behind the balance; null without wallet:read. */
export async function customerWalletRowsD1(db: Db, profile: CustomerProfileD1, search: Search) {
  if (!(await can({ wallet: ["read"] }))) return null;
  const { timezone } = await getAppSettingsD1(db);
  const sort: SortState<(typeof SORTABLE)[number]> = parseSort(search, [...SORTABLE], { column: "time", dir: "desc" });
  const direction = search.direction === "credit" || search.direction === "debit" ? search.direction : undefined;
  const facet: FacetDef = { kind: "search", fields: ["memo", "source"] };
  const { page } = parseFilterState([facet], search);
  const [{ rows, total }, sources] = await Promise.all([
    walletLedgerRows({ q: search.q?.trim(), userId: profile.id, sourceType: search.source || undefined, direction, sort, page }),
    db.selectDistinct({ sourceType: s.walletLedger.sourceType }).from(s.walletLedger).where(and(eq(s.walletLedger.userId, profile.id))),
  ]);
  const shaped = shapeWalletRows(
    // The ledger table's CHECK limits direction to these two.
    rows.map((r) => ({ ...r, direction: r.direction as "credit" | "debit" })),
    sources,
    timezone,
  );
  return { sources: shaped.sources, sort, total, page: page.page, size: page.size, rows: shaped.rows };
}
