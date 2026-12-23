import { countRenewals, getCustomerRenewal, listRenewals, listRenewedCustomers, type CustomerRenewal, type RenewalCounts, type RenewalRow, type RenewedCustomerRow } from "./renewals.service.d1";

import { zonedDateIso } from "@foundry/commons";
import { dayRange } from "@foundry/commons/util/dates";
import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import type { Db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { requestNow } from "@/lib/dates/request-now";
import { withListDatesD1 } from "@/lib/list/default-month.d1";
import { resolveOwnerParam } from "@/lib/list/presets";
import { appOrigin } from "@/lib/runtime/env";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { listAssignableStaff } from "@/lib/staff/assignable-staff.d1";
import { customerRenewalEffectsD1 } from "./effects.d1";
import { parseRenewalsFilter, resolveRange, type RenewalsFilter } from "./filters";
import { renewalFacets } from "./renewals-facets";


// The service leaves a money field out when the viewer may not see it; the page types carry it as null.
type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

async function scope(db: Db) {
  const session = (await getSession()) as Session;
  const [visible, { timezone }] = await Promise.all([resolveSessionVisibleOrgIds(session), getAppSettingsD1(db)]);
  const today = zonedDateIso(requestNow(), timezone);
  const day = dayRange(today, timezone);
  return { visible, timezone, today, viewer: session?.user.id, day: { dayStart: day.start, dayEnd: day.end } };
}

const money = async () => {
  const [wallet, finance] = await Promise.all([can({ wallet: ["read"] }), can({ finance: ["read"] })]);
  return { wallet, finance };
};

/** The staff client whose assignable staff the owner filter lists (null for the default client). */
const ownClient = () => requireStaffOrg().catch(() => null);

export async function renewalsFrameD1(db: Db, search: Record<string, string | undefined>) {
  const { timezone } = await getAppSettingsD1(db);
  // Same date rules as Orders: this month by default, and a text search spans all dates.
  const sp = withListDatesD1(search, timezone);
  const f = parseRenewalsFilter(sp);
  const { visible } = await scope(db);
  const ownerOptions = f.tab === "customers" ? [] : (await listAssignableStaff(db, visible, await ownClient())).map((o) => ({ value: o.publicId, label: o.name }));
  const { wallet, finance } = await money();
  const { page } = parseFilterState(renewalFacets(f, ownerOptions, finance), sp);
  return { f, timezone, ownerOptions, canWallet: wallet, canFinance: finance, page: page.page, size: page.size };
}

export async function renewalCountsD1(db: Db, f: RenewalsFilter): Promise<RenewalCountsView> {
  const { visible, today, timezone } = await scope(db);
  const { finance } = await money();
  // The renewed-customers tab keeps the regular-plan cards above it.
  const counts = await countRenewals(db, visible, f.type ?? "regular", today, resolveRange(f, timezone), { finance });
  return { ...counts, renewedNotPaid: finance ? (counts.renewedNotPaid ?? 0) : null };
}

export async function renewalPlanListD1(db: Db, f: RenewalsFilter, page: number, size: number) {
  const { visible, today, timezone, viewer, day } = await scope(db);
  const { wallet, finance } = await money();
  const owner = resolveOwnerParam(f.owner ?? undefined, viewer) ?? null;
  const unpaidHidden = !finance && (f.status === "unpaid" || f.status === "booked_unpaid");
  const result = await listRenewals(db, visible, { ...f, owner, status: unpaidHidden ? null : f.status }, today, { page, size }, resolveRange(f, timezone), day, { finance, wallet });
  const rows = result.items.map((r) => ({ ...r, walletCoins: r.walletCoins ?? null, totalSpent: r.totalSpent ?? null })) as RenewalListRow[];
  return { rows, total: result.total, today };
}

export async function renewedCustomerListD1(db: Db, f: RenewalsFilter, page: number, size: number) {
  const { visible, today } = await scope(db);
  const { finance } = await money();
  const result = await listRenewedCustomers(db, visible, { renewedWithin: f.renewed, q: f.q, from: f.from, to: f.to }, { page, size }, { finance });
  const rows = result.items.map((r) => ({ ...r, totalSpent: r.totalSpent ?? null })) as RenewedListRow[];
  return { rows, total: result.total, today };
}

/** One customer's renewals, or null when there is nothing this viewer may see. */
export async function renewalCustomerPageDataD1(db: Db, publicId: string) {
  const { visible, today, timezone } = await scope(db);
  const [{ wallet, finance }, canGive] = await Promise.all([money(), can({ wallet: ["give"] })]);
  const found = await getCustomerRenewal(db, visible, publicId, { finance, wallet }, customerRenewalEffectsD1(db));
  if (!found) return null;
  const data = {
    ...found,
    walletCoins: wallet ? (found.walletCoins ?? null) : null,
    // Shown only inside the wallet card, so both are needed.
    totalSpent: wallet && finance ? (found.totalSpent ?? null) : null,
    // Without finance:read an unpaid next plan reads as booked, as in the list, and has no payment to chase.
    plans: finance ? found.plans : found.plans.map((p) => ({ ...p, next: p.next === "unpaid" ? ("renewed" as const) : p.next, unpaidPaymentPublicId: null })),
  } as CustomerRenewalView;
  return { data, today, now: requestNow(), timezone, canWallet: wallet, canFinance: finance, canGive, renewUrl: `${appOrigin()}/me/renew` };
}

export type RenewedListRow = Omit<RenewedCustomerRow, "totalSpent"> & { totalSpent: string | null };

export type RenewalListRow = Omit<RenewalRow, "walletCoins" | "totalSpent"> & { walletCoins: number | null; totalSpent: string | null };

export type RenewalCountsView = Omit<RenewalCounts, "renewedNotPaid"> & { renewedNotPaid: number | null };

export type CustomerRenewalView = Omit<CustomerRenewal, "walletCoins" | "totalSpent"> & { walletCoins: number | null; totalSpent: string | null };
