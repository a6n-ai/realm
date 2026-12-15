import { and, asc, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { addons as addonCatalog, orderAddons, plans } from "@/db/schema";
import { dishCategoryRef } from "./dish-category-ref";
import type { TuCategory } from "./format-tu";

/**
 * Catalog add-ons as extra rows in every tiffin. Each qty of an order's add-on is one
 * more row of its dish category at its own TU, appended after the meal size's own rows
 * (sortOrder above any real item). Picks, portions, kitchen and labels read these rows
 * alongside meal_size_items; swaps never do — swap-options reads meal_size_items only,
 * and appending keeps every swap's fromRow pointing at the same meal row.
 */
import { ADDON_SORT_BASE } from "./grid-types";
import { round2 } from "@foundry/commons/util/money";
import { buildSubscriptionAddons, type SubscriptionAddon } from "./order-addon-items.pure";

export {
  addonPickIndexes,
  buildSubscriptionAddons,
  countsWithAddons,
  countsWithoutAddons,
  type SubscriptionAddon,
} from "./order-addon-items.pure";

export type AddonItemRow = {
  category: string;
  tuAmount: string;
  sortOrder: number;
  // Picks follow the add-on's own plan ("Veg Sabzi" → veg), never the order's.
  planId: bigint;
  // Tried in order on a day with no planId dish in this category (see rowPlanIds).
  fallbackPlanIds: bigint[];
  maxTuAmount: null;
  addon: true;
};

export async function addonItemsByOrder(orderIds: bigint[]): Promise<Map<bigint, AddonItemRow[]>> {
  const out = new Map<bigint, AddonItemRow[]>();
  if (orderIds.length === 0) return out;
  const rows = await db
    .select({ orderId: orderAddons.orderId, category: orderAddons.category, tuAmount: orderAddons.tuAmount, qty: orderAddons.qty, planId: sql<bigint>`${orderAddons.planId}`.mapWith(BigInt), fallbackPlanIds: orderAddons.fallbackPlanIds })
    .from(orderAddons)
    .where(and(inArray(orderAddons.orderId, [...new Set(orderIds)]), isNotNull(orderAddons.planId)))
    .orderBy(orderAddons.id);
  for (const r of rows) {
    const list = out.get(r.orderId) ?? [];
    for (let i = 0; i < r.qty; i++) {
      list.push({ category: r.category, tuAmount: r.tuAmount, sortOrder: ADDON_SORT_BASE + list.length, planId: r.planId, fallbackPlanIds: r.fallbackPlanIds, maxTuAmount: null, addon: true });
    }
    out.set(r.orderId, list);
  }
  return out;
}

export async function loadSubscriptionAddons(orderIds: bigint[]): Promise<Map<bigint, SubscriptionAddon[]>> {
  if (orderIds.length === 0) return new Map();
  const rows = await db
    .select({ orderId: orderAddons.orderId, name: orderAddons.addonName, qty: orderAddons.qty, category: orderAddons.category, tuAmount: orderAddons.tuAmount })
    .from(orderAddons)
    .where(inArray(orderAddons.orderId, orderIds))
    .orderBy(asc(orderAddons.id));
  if (rows.length === 0) return new Map();
  const cats = new Map<string, TuCategory>(
    (await dishCategoryRef()).categories
      .map((c) => [c.key, { selectable: c.selectable, tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel }]),
  );
  return buildSubscriptionAddons(rows, cats);
}

export async function addonItemsForOrder(orderId: bigint): Promise<AddonItemRow[]> {
  return (await addonItemsByOrder([orderId])).get(orderId) ?? [];
}

/** order_addons rows for a priced order: the snapshot of what each tiffin carries and costs. */
export function orderAddonValues(
  orderId: bigint,
  addons: { key: string; name: string; category: string; planKey?: string | null; tuAmount: number; pricePerTiffin: number; qty: number }[],
  tiffinCount: number,
  organizationId: string | null,
) {
  return addons.map((a) => {
    // addons.plan_id is NOT NULL, so a priced add-on always carries its plan.
    if (!a.planKey) throw new Error(`Add-on ${a.key} has no plan`);
    return {
      orderId,
      addonKey: a.key,
      addonName: a.name,
      category: a.category,
      planId: sql<bigint>`(select ${plans.id} from ${plans} where ${plans.key} = ${a.planKey})`,
      fallbackPlanIds: sql<bigint[]>`coalesce((select ${addonCatalog.fallbackPlanIds} from ${addonCatalog} where ${addonCatalog.key} = ${a.key}), '{}'::bigint[])`,
      tuAmount: a.tuAmount.toFixed(2),
      pricePerTiffin: a.pricePerTiffin.toFixed(2),
      qty: a.qty,
      amount: round2(a.pricePerTiffin * a.qty * tiffinCount).toFixed(2),
      organizationId,
    };
  });
}
