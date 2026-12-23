import { and, eq, max } from "drizzle-orm";
import { NotFoundError } from "@foundry/commons";
import { overviewSections } from "@/app/(dashboard)/dashboard/customers/[id]/overview-sections";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { addressScopeFor, createAddressServiceD1 } from "@/lib/services/addresses.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { currentRate } from "@/lib/wallet/wallet-balances.service.d1";
import { balance } from "@/lib/wallet/wallet.d1";
import { getCustomerInquiries, getCustomerOrders, getCustomerPayments, getCustomerProfile, getCustomerSpend } from "@/lib/wire/customers.d1";
import { overviewAddress, shapeCustomerHeader } from "./customer-record.shape";

export type CustomerProfileD1 = Awaited<ReturnType<typeof getCustomerProfile>>;

// The caller gates the page (customer:read); what a section needs beyond that is checked here. The profile carries the internal id.
export async function customerProfileD1(publicId: string): Promise<CustomerProfileD1 | null> {
  try {
    return await getCustomerProfile(publicId);
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }
}

/** Tabs the viewer cannot open are not offered; each tab still checks its own permission. */
export async function customerHiddenTabsD1(): Promise<string[]> {
  const [wallet, order] = await Promise.all([can({ wallet: ["read"] }), can({ order: ["read"] })]);
  return [...(wallet ? [] : ["/wallet"]), ...(order ? [] : ["/orders", "/renewals"])];
}

export async function customerHeaderDataD1(db: Db, profile: CustomerProfileD1) {
  const [canGive, canWallet, canOrder, canFinance, canWrite, canNotify, settings] = await Promise.all([
    can({ wallet: ["give"] }),
    can({ wallet: ["read"] }),
    can({ order: ["read"] }),
    can({ finance: ["read"] }),
    can({ customer: ["write"] }),
    can({ notification: ["write"] }),
    getAppSettingsD1(db),
  ]);
  const [coinBalance, rate, [plan], orderRows, spend] = await Promise.all([
    canWallet ? balance(db, profile.id) : 0,
    canWallet ? currentRate(db) : null,
    canOrder
      ? db.select({ planEnd: max(s.deliveries.deliveryDate) }).from(s.deliveries).innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(and(eq(s.orders.userId, profile.id), eq(s.orders.status, "active")))
      : [],
    canOrder ? getCustomerOrders(profile.id, { withPayments: false }) : null,
    canFinance ? getCustomerSpend(profile.id) : null,
  ]);
  return shapeCustomerHeader({
    profile,
    can: { give: canGive, wallet: canWallet, invite: canWrite && canNotify },
    settings,
    coinBalance,
    rate,
    planEnd: plan?.planEnd ?? null,
    orderRows,
    spend,
  });
}

/** `orgId` is the client the request resolved to: addresses saved under another client stay out of this page, as they did on Postgres. */
export async function customerAddressesD1(db: Db, publicId: string, orgId: string | null) {
  return createAddressServiceD1(db, { zoneFor: async () => null }).list(await addressScopeFor(db, publicId, orgId));
}

export async function customerOverviewDataD1(db: Db, profile: CustomerProfileD1, orgId: string | null) {
  const [{ timezone }, saved, shown] = await Promise.all([getAppSettingsD1(db), customerAddressesD1(db, profile.publicId, orgId), overviewSections(can)]);
  const [payment, inquiries] = await Promise.all([
    shown.includes("payment") ? getCustomerPayments(profile.id).then((r) => r.payment) : null,
    shown.includes("inquiries") ? getCustomerInquiries(profile.id) : null,
  ]);
  return {
    publicId: profile.publicId,
    createdAt: profile.createdAt,
    timezone,
    address: overviewAddress(saved, profile),
    locale: profile.locale,
    contact: shown.includes("contact") ? { email: profile.email, phone: profile.phone, emailVerified: profile.emailVerified } : null,
    payment: payment && { totalPaid: payment.totalPaid, pendingCount: payment.pendingCount, lastMethod: payment.lastMethod },
    inquiries,
  };
}
