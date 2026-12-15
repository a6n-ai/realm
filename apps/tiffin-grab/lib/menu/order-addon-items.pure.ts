import { formatTuHuman, isCountCategory, type TuCategory } from "./format-tu";
import { slotRowsAfterSwaps, type MealSizeItemRow, type PortionSwap } from "./pick-size";

export { countsWithAddons, countsWithoutAddons } from "./composition-counts";

export type AddonViewRow<Id extends bigint | string = bigint> = {
  orderId: Id;
  name: string;
  qty: number;
  category: string;
  tuAmount: string;
};

/** Portions read as oz/roti, never raw TU; roti/rice add-ons fold into one total, a sabzi is a row each. */
export type SubscriptionAddon = {
  name: string;
  qty: number;
  category: string;
  /** Roti/rice: every qty folds into one total ("2 roti"); else each qty is its own row (a sabzi). */
  folded: boolean;
  /** The folded total, or one row's portion; null when the category is unknown. */
  portion: string | null;
};

export function buildSubscriptionAddons<Id extends bigint | string = bigint>(
  rows: AddonViewRow<Id>[],
  cats: Map<string, TuCategory>,
): Map<Id, SubscriptionAddon[]> {
  const out = new Map<Id, SubscriptionAddon[]>();
  for (const a of rows) {
    const tu = cats.get(a.category);
    const folded = isCountCategory(tu, { unsetIsCount: true });
    const list = out.get(a.orderId) ?? [];
    list.push({ name: a.name, qty: a.qty, category: a.category, folded, portion: tu ? formatTuHuman(tu, Number(a.tuAmount) * (folded ? a.qty : 1)) : null });
    out.set(a.orderId, list);
  }
  return out;
}

/**
 * Which picks (1-based, per category) are add-on rows once the day's swaps are folded in.
 * slotRowsAfterSwaps keeps each slot's source row, so a slot is an add-on exactly when its
 * source row is one — whatever swaps gave away or brought in around it.
 */
export function addonPickIndexes(
  items: (MealSizeItemRow & { addon?: true })[],
  swaps: PortionSwap[],
  categoriesByKey?: Map<string, TuCategory>,
): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  if (!items.some((i) => i.addon)) return out;
  for (const [category, slots] of slotRowsAfterSwaps(items, swaps, categoriesByKey)) {
    const sorted = items.filter((i) => i.category === category).sort((a, b) => a.sortOrder - b.sortOrder);
    slots.forEach((slot, i) => {
      if (slot.row != null && sorted[slot.row]?.addon) {
        const set = out.get(category) ?? new Set<number>();
        set.add(i + 1);
        out.set(category, set);
      }
    });
  }
  return out;
}
