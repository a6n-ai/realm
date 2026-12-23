import { round2 } from "@foundry/commons/util/money";
import { and, asc, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks } from "./batch.d1";
import type { TuCategory } from "./format-tu";
import { ADDON_SORT_BASE } from "./grid-types";
import { buildSubscriptionAddons, type SubscriptionAddon } from "./order-addon-items.pure";

export {
  addonPickIndexes,
  buildSubscriptionAddons,
  countsWithAddons,
  countsWithoutAddons,
  type SubscriptionAddon,
} from "./order-addon-items.pure";

/**
 * Catalog add-ons as extra rows in every tiffin. Each qty of an order's add-on is one
 * more row of its dish category at its own TU, appended after the meal size's own rows
 * (sortOrder above any real item). Picks, portions, kitchen and labels read these rows
 * alongside meal_size_items; swaps never do — swap-options reads meal_size_items only,
 * and appending keeps every swap's fromRow pointing at the same meal row.
 */
export type AddonItemRow = {
  category: string;
  tuAmount: string;
  sortOrder: number;
  // Picks follow the add-on's own plan ("Veg Sabzi" → veg), never the order's.
  planId: string;
  // Tried in order on a day with no planId dish in this category (see rowPlanIds).
  fallbackPlanIds: string[];
  maxTuAmount: null;
  addon: true;
};

export async function addonItemsByOrder(db: Db, orderIds: string[]): Promise<Map<string, AddonItemRow[]>> {
  const out = new Map<string, AddonItemRow[]>();
  const uniqueIds = [...new Set(orderIds)];
  if (uniqueIds.length === 0) return out;
  const rows = (await Promise.all(
    chunks(uniqueIds).map((c) =>
      db
        .select({
          orderId: s.orderAddons.orderId,
          category: s.orderAddons.category,
          tuAmount: s.orderAddons.tuAmount,
          qty: s.orderAddons.qty,
          planId: s.orderAddons.planId,
          fallbackPlanIds: s.orderAddons.fallbackPlanIds,
        })
        .from(s.orderAddons)
        .where(and(inArray(s.orderAddons.orderId, c), isNotNull(s.orderAddons.planId)))
        .orderBy(asc(s.orderAddons.createdAt), sql`${s.orderAddons}.rowid`),
    ),
  )).flat();
  for (const r of rows) {
    const list = out.get(r.orderId) ?? [];
    for (let i = 0; i < r.qty; i++) {
      list.push({
        category: r.category,
        tuAmount: r.tuAmount,
        sortOrder: ADDON_SORT_BASE + list.length,
        planId: r.planId,
        fallbackPlanIds: r.fallbackPlanIds,
        maxTuAmount: null,
        addon: true,
      });
    }
    out.set(r.orderId, list);
  }
  return out;
}

export async function loadSubscriptionAddons(db: Db, orderIds: string[]): Promise<Map<string, SubscriptionAddon[]>> {
  const uniqueIds = [...new Set(orderIds)];
  if (uniqueIds.length === 0) return new Map();
  const rows = (await Promise.all(
    chunks(uniqueIds).map((c) =>
      db
        .select({
          orderId: s.orderAddons.orderId,
          name: s.orderAddons.addonName,
          qty: s.orderAddons.qty,
          category: s.orderAddons.category,
          tuAmount: s.orderAddons.tuAmount,
        })
        .from(s.orderAddons)
        .where(inArray(s.orderAddons.orderId, c))
        .orderBy(asc(s.orderAddons.createdAt), sql`${s.orderAddons}.rowid`),
    ),
  )).flat();
  if (rows.length === 0) return new Map();
  const catRows = await db
    .select({
      key: s.dishCategories.key,
      selectable: s.dishCategories.selectable,
      tuUnitType: s.dishCategories.tuUnitType,
      tuUnitSize: s.dishCategories.tuUnitSize,
      tuUnitLabel: s.dishCategories.tuUnitLabel,
    })
    .from(s.dishCategories);
  const cats = new Map<string, TuCategory>(
    catRows.map((c) => [c.key, { selectable: c.selectable, tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel }]),
  );
  return buildSubscriptionAddons(rows, cats);
}

/** Add-on rows for one order, expanded by qty after meal_size_items sortOrders. Shared with resolve-delivery-meal.d1. */
export async function addonItemsForOrder(db: Db, orderId: string): Promise<AddonItemRow[]> {
  return (await addonItemsByOrder(db, [orderId])).get(orderId) ?? [];
}

/** order_addons rows for a priced order: the snapshot of what each tiffin carries and costs. */
export function orderAddonValues(
  orderId: string,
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
      planId: sql<string>`(select ${s.plans.id} from ${s.plans} where ${s.plans.key} = ${a.planKey})`,
      fallbackPlanIds: sql<string[]>`coalesce((select ${s.addons.fallbackPlanIds} from ${s.addons} where ${s.addons.key} = ${a.key}), '[]')`,
      tuAmount: a.tuAmount.toFixed(2),
      pricePerTiffin: a.pricePerTiffin.toFixed(2),
      qty: a.qty,
      amount: round2(a.pricePerTiffin * a.qty * tiffinCount).toFixed(2),
      organizationId,
    };
  });
}
