import { formatMoney, formatPhone } from "@foundry/commons";
import { formatDateOnly, formatEpoch } from "@/lib/format/datetime";

type Card = { key: "orders" | "active" | "spend" | "coins" | "last"; label: string; value: string | number; hint?: string; href?: string };

type HeaderIn = {
  profile: { publicId: string; name: string | null; email: string | null; phone: string | null };
  can: { give: boolean; wallet: boolean; invite: boolean };
  settings: { timezone: string; currency: string };
  coinBalance: number;
  rate: number | null;
  planEnd: string | null;
  orderRows: { status: string; createdAt: number }[] | null;
  spend: { lifetimeSpend: number; firstOrderAt: number | null } | null;
};

/** Each card reads only its own section's data, and only when the viewer may see that section (a null input hides it). */
export function shapeCustomerHeader(i: HeaderIn) {
  const { profile, settings, coinBalance, rate, orderRows, spend } = i;
  const id = profile.publicId;
  const usd = (v: number) => formatMoney(v, settings.currency);
  const day = (ms: number) => formatEpoch(ms, { mode: "date", timeZone: settings.timezone });
  const cards: Card[] = [];
  const active = orderRows?.filter((o) => o.status === "active").length ?? 0;
  if (orderRows) {
    cards.push(
      { key: "orders", label: "Orders", value: orderRows.length, hint: `${active} active`, href: `/dashboard/customers/${id}/orders` },
      { key: "active", label: "Active", value: active, hint: active && i.planEnd ? `ends ${formatDateOnly(i.planEnd)}` : "No active plan", href: `/dashboard/customers/${id}/orders?status=active` },
    );
  }
  if (spend) cards.push({ key: "spend", label: "Lifetime spend", value: usd(spend.lifetimeSpend), hint: spend.firstOrderAt ? `since ${day(spend.firstOrderAt)}` : "no orders yet" });
  if (i.can.wallet) cards.push({ key: "coins", label: "Wallet coins", value: coinBalance, hint: rate == null ? undefined : `≈ ${usd(coinBalance * rate)}` });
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
    canInvite: i.can.invite,
    // Coins are money: gated by the wallet verbs.
    give: i.can.give ? { balance: coinBalance, who: profile.name || profile.email || "this customer" } : null,
    cards,
  };
}

type Addr = { isDefault: boolean; addressUnit: string | null; addressLine: string; city: string; postalCode: string };
type ProfileAddr = { addressLine: string | null; city: string | null; province: string | null; postalCode: string | null };

/** The default saved address is the account's address now; the users.address columns are only a fallback until every customer's book is backfilled. */
export function overviewAddress(saved: Addr[], profile: ProfileAddr): string {
  const def = saved.find((a) => a.isDefault);
  return (def ? [def.addressUnit ? `${def.addressUnit} – ${def.addressLine}` : def.addressLine, def.city, def.postalCode] : [profile.addressLine, profile.city, profile.province, profile.postalCode]).filter(Boolean).join(", ");
}
