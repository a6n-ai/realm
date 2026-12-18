import { and, eq, max } from "drizzle-orm";
import { NotFoundError } from "@foundry/commons";
import { overviewSections } from "@/app/(dashboard)/dashboard/customers/[id]/overview-sections";
import { db } from "@/db/client";
import { deliveries, orders } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { overviewAddress, shapeCustomerHeader } from "./customer-record.shape";
import { addressScopeFor, addressService } from "@/lib/services/addresses.service";
import { getCustomerInquiries, getCustomerOrders, getCustomerPayments, getCustomerProfile, getCustomerSpend } from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { currentRate } from "@/lib/wallet/wallet-balances.service";
import { walletService } from "@/lib/wallet/wallet.service";

export type CustomerProfile = Awaited<ReturnType<typeof getCustomerProfile>>;

// The caller gates the page (customer:read); what a section needs beyond that is checked here. The profile carries the
// internal id: it goes in, never out.

export async function customerProfile(publicId: string): Promise<CustomerProfile | null> {
  try {
    return await getCustomerProfile(publicId);
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }
}

/** Tabs the viewer cannot open are not offered; each tab still checks its own permission. */
export async function customerHiddenTabs(): Promise<string[]> {
  const [wallet, order] = await Promise.all([can({ wallet: ["read"] }), can({ order: ["read"] })]);
  return [...(wallet ? [] : ["/wallet"]), ...(order ? [] : ["/orders", "/renewals"])];
}


export async function customerHeaderData(profile: CustomerProfile) {
  const id = profile.publicId;
  const [canGive, canWallet, canOrder, canFinance, canWrite, canNotify, { timezone, currency }] = await Promise.all([
    can({ wallet: ["give"] }),
    can({ wallet: ["read"] }),
    can({ order: ["read"] }),
    can({ finance: ["read"] }),
    can({ customer: ["write"] }),
    can({ notification: ["write"] }),
    getAppSettings(),
  ]);
  // Each card reads only its own section's data, and only when the viewer may see that section.
  const [coinBalance, rate, [plan], orderRows, spend] = await Promise.all([
    canWallet ? walletService.balance(profile.id) : 0,
    canWallet ? currentRate() : null,
    canOrder
      ? db
          .select({ planEnd: max(deliveries.deliveryDate) })
          .from(deliveries)
          .innerJoin(orders, eq(orders.id, deliveries.orderId))
          .where(and(eq(orders.userId, profile.id), eq(orders.status, "active")))
      : [],
    canOrder ? getCustomerOrders(profile.id, { withPayments: false }) : null,
    canFinance ? getCustomerSpend(profile.id) : null,
  ]);
  return shapeCustomerHeader({
    profile,
    can: { give: canGive, wallet: canWallet, invite: canWrite && canNotify },
    settings: { timezone, currency },
    coinBalance,
    rate,
    planEnd: plan?.planEnd ?? null,
    orderRows,
    spend,
  });
}

export async function customerAddresses(publicId: string) {
  return addressService.list(await addressScopeFor(publicId));
}

export async function customerOverviewData(profile: CustomerProfile) {
  const [{ timezone }, saved, shown] = await Promise.all([getAppSettings(), customerAddresses(profile.publicId), overviewSections(can)]);
  const [payment, inquiries] = await Promise.all([
    shown.includes("payment") ? getCustomerPayments(profile.id).then((r) => r.payment) : null,
    shown.includes("inquiries") ? getCustomerInquiries(profile.id) : null,
  ]);
  const address = overviewAddress(saved, profile);
  return {
    publicId: profile.publicId,
    createdAt: profile.createdAt,
    timezone,
    address,
    locale: profile.locale,
    contact: shown.includes("contact") ? { email: profile.email, phone: profile.phone, emailVerified: profile.emailVerified } : null,
    payment: payment && { totalPaid: payment.totalPaid, pendingCount: payment.pendingCount, lastMethod: payment.lastMethod },
    inquiries,
  };
}
