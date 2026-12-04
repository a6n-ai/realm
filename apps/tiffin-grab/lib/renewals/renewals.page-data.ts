import { zonedDateIso } from "@foundry/commons";
import { dayRange } from "@foundry/commons/util/dates";
import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { requestNow } from "@/lib/dates/request-now";
import { withListDates } from "@/lib/list/default-month";
import { loadOwnerOptions } from "@/lib/list/facet-options";
import { resolveOwnerParam } from "@/lib/list/presets";
import { appOrigin } from "@/lib/runtime/env";
import { getAppSettings } from "@/lib/settings";
import { hideUnpaidStatus, parseRenewalsFilter, resolveRange, type RenewalsFilter } from "./filters";
import { renewalFacets } from "./renewals-facets";
import { countRenewals, getCustomerRenewal, listRenewals, listRenewedCustomers, type CustomerRenewal, type RenewalCounts, type RenewalRow, type RenewedCustomerRow } from "./renewals.service";

// The Renewals pages' data, shared by both apps. The page guard (order:read) stays in each app; the money gates live here.
export type RenewalCountsView = Omit<RenewalCounts, "renewedNotPaid"> & { renewedNotPaid: number | null };
export type RenewalListRow = Omit<RenewalRow, "walletCoins" | "totalSpent"> & { walletCoins: number | null; totalSpent: string | null };
export type RenewedListRow = Omit<RenewedCustomerRow, "totalSpent"> & { totalSpent: string | null };
export type CustomerRenewalView = Omit<CustomerRenewal, "walletCoins" | "totalSpent"> & { walletCoins: number | null; totalSpent: string | null };

async function scope() {
  const session = await getSession();
  const [visible, { timezone }] = await Promise.all([resolveSessionVisibleOrgIds(session), getAppSettings()]);
  const today = zonedDateIso(requestNow(), timezone);
  const day = dayRange(today, timezone);
  return { visible, timezone, today, viewer: session?.user.id, day: { dayStart: day.start, dayEnd: day.end } };
}

const money = async () => {
  const [wallet, finance] = await Promise.all([can({ wallet: ["read"] }), can({ finance: ["read"] })]);
  return { wallet, finance };
};

/** Renewal rows as this viewer may see them: coins need wallet:read, spend and the unpaid state finance:read. */
export function hideRenewalMoney<T extends RenewalRow>(rows: T[], { wallet, finance }: { wallet: boolean; finance: boolean }) {
  return hideUnpaidStatus(rows, finance).map((r) => ({ ...r, walletCoins: wallet ? r.walletCoins : null, totalSpent: finance ? r.totalSpent : null }));
}

export async function renewalsFrame(search: Record<string, string | undefined>) {
  // Same date rules as Orders: this month by default, and a text search spans all dates.
  const sp = await withListDates(search);
  const f = parseRenewalsFilter(sp);
  const { timezone } = await getAppSettings();
  // Value and label only: the shared option type also allows markup, which cannot cross the wire.
  const ownerOptions = f.tab === "customers" ? [] : (await loadOwnerOptions()).map((o) => ({ value: o.value, label: String(o.label) }));
  const { wallet, finance } = await money();
  // Same page/size rules as every other list (default 25, sizes 10/25/50/100).
  const { page } = parseFilterState(renewalFacets(f, ownerOptions, finance), sp);
  return { f, timezone, ownerOptions, canWallet: wallet, canFinance: finance, page: page.page, size: page.size };
}

export async function renewalCounts(f: RenewalsFilter): Promise<RenewalCountsView> {
  const { visible, today, timezone } = await scope();
  const { finance } = await money();
  // The renewed-customers tab keeps the regular-plan cards above it.
  const counts = await countRenewals(visible, f.type ?? "regular", today, resolveRange(f, timezone));
  return { ...counts, renewedNotPaid: finance ? counts.renewedNotPaid : null };
}

export async function renewalPlanList(f: RenewalsFilter, page: number, size: number) {
  const { visible, today, timezone, viewer, day } = await scope();
  const { wallet, finance } = await money();
  const owner = resolveOwnerParam(f.owner ?? undefined, viewer) ?? null;
  const unpaidHidden = !finance && (f.status === "unpaid" || f.status === "booked_unpaid");
  const result = await listRenewals(visible, { ...f, owner, status: unpaidHidden ? null : f.status }, today, { page, size }, resolveRange(f, timezone), day);
  const rows: RenewalListRow[] = hideRenewalMoney(result.items, { wallet, finance });
  return { rows, total: result.total, today };
}

export async function renewedCustomerList(f: RenewalsFilter, page: number, size: number) {
  const { visible, today } = await scope();
  const { finance } = await money();
  const result = await listRenewedCustomers(visible, { renewedWithin: f.renewed, q: f.q, from: f.from, to: f.to }, { page, size });
  const rows: RenewedListRow[] = result.items.map((r) => ({ ...r, totalSpent: finance ? r.totalSpent : null }));
  return { rows, total: result.total, today };
}

/** One customer's renewals, or null when there is nothing this viewer may see. */
export async function renewalCustomerPageData(publicId: string) {
  const { visible, today, timezone } = await scope();
  const found = await getCustomerRenewal(visible, publicId);
  if (!found) return null;
  const [{ wallet, finance }, canGive] = await Promise.all([money(), can({ wallet: ["give"] })]);
  const data: CustomerRenewalView = {
    ...found,
    walletCoins: wallet ? found.walletCoins : null,
    // Shown only inside the wallet card, so both are needed.
    totalSpent: wallet && finance ? found.totalSpent : null,
    // Without finance:read an unpaid next plan reads as booked, as in the list, and has no payment to chase.
    plans: finance ? found.plans : found.plans.map((p) => ({ ...p, next: p.next === "unpaid" ? ("renewed" as const) : p.next, unpaidPaymentPublicId: null })),
  };
  return { data, today, now: requestNow(), timezone, canWallet: wallet, canFinance: finance, canGive, renewUrl: `${appOrigin()}/me/renew` };
}
