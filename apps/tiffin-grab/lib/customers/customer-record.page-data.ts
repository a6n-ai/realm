import { and, eq, max } from "drizzle-orm";
import { formatMoney, formatPhone, NotFoundError } from "@foundry/commons";
import { overviewSections } from "@/app/(dashboard)/dashboard/customers/[id]/overview-sections";
import { db } from "@/db/client";
import { deliveries, orders } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { formatDateOnly, formatEpoch } from "@/lib/format/datetime";
import { addressScopeFor, addressService } from "@/lib/services/addresses.service";
import { getCustomerInquiries, getCustomerOrders, getCustomerPayments, getCustomerProfile, getCustomerSpend } from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/settings";
import { currentRate } from "@/lib/wallet/wallet-balances.service";
import { walletService } from "@/lib/wallet/wallet.service";

export type CustomerProfile = Awaited<ReturnType<typeof getCustomerProfile>>;

// Each app gates the page (customer:read) before calling these; what a section needs beyond that is checked here.
// The profile carries the internal id: it goes in, never out.

/** The customer behind a public id; null when there is none. */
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

type Card = { key: "orders" | "active" | "spend" | "coins" | "last"; label: string; value: string | number; hint?: string; href?: string };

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
  const usd = (v: number) => formatMoney(v, currency);
  const day = (ms: number) => formatEpoch(ms, { mode: "date", timeZone: timezone });
  const cards: Card[] = [];
  const active = orderRows?.filter((o) => o.status === "active").length ?? 0;
  if (orderRows) {
    cards.push(
      { key: "orders", label: "Orders", value: orderRows.length, hint: `${active} active`, href: `/dashboard/customers/${id}/orders` },
      { key: "active", label: "Active", value: active, hint: active && plan?.planEnd ? `ends ${formatDateOnly(plan.planEnd)}` : "No active plan", href: `/dashboard/customers/${id}/orders?status=active` },
    );
  }
  if (spend) cards.push({ key: "spend", label: "Lifetime spend", value: usd(spend.lifetimeSpend), hint: spend.firstOrderAt ? `since ${day(spend.firstOrderAt)}` : "no orders yet" });
  if (canWallet) cards.push({ key: "coins", label: "Wallet coins", value: coinBalance, hint: rate == null ? undefined : `≈ ${usd(coinBalance * rate)}` });
  if (orderRows) {
    // Orders arrive newest first.
    const last = orderRows[0];
    cards.push({ key: "last", label: "Last order", value: last ? day(last.createdAt) : "—", hint: last ? last.status : "no orders yet" });
  }
  return {
    publicId: id,
    title: profile.name || profile.email || "Customer",
    contact: [profile.phone ? formatPhone(profile.phone) : null, profile.email].filter(Boolean).join(" · "),
    email: profile.email,
    // Mirrors resendCustomerInvite: customer:write plus the notification write it sends with.
    canInvite: canWrite && canNotify,
    // Coins are money: gated by the wallet verbs.
    give: canGive ? { balance: coinBalance, who: profile.name || profile.email || "this customer" } : null,
    cards,
  };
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
  // The default saved address is the account's address now; the users.address columns are
  // only a fallback until every customer's book is backfilled.
  const def = saved.find((a) => a.isDefault);
  const address = (
    def
      ? [def.addressUnit ? `${def.addressUnit} – ${def.addressLine}` : def.addressLine, def.city, def.postalCode]
      : [profile.addressLine, profile.city, profile.province, profile.postalCode]
  )
    .filter(Boolean)
    .join(", ");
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
