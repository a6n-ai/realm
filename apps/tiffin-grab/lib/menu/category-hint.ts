// "N needed" hint for the menu builder: the most rows any one meal size has in a (category, plan) slot.
// Keyed by slot because sizes and items can target different plans. Ids are bigint on Postgres and text on D1.
export function maxQtyBySlot<Id extends bigint | string>(
  items: { mealSizeId: Id | null; category: string; planId: Id }[],
  planPublicById: Map<Id, string>,
): Record<string, number> {
  const perMealSize = new Map<string, { category: string; planId: Id; count: number }>();
  for (const i of items) {
    const key = `${i.mealSizeId}:${i.category}:${i.planId}`;
    const entry = perMealSize.get(key) ?? { category: i.category, planId: i.planId, count: 0 };
    entry.count++;
    perMealSize.set(key, entry);
  }
  const out: Record<string, number> = {};
  for (const { category, planId, count } of perMealSize.values()) {
    const planPublicId = planPublicById.get(planId);
    if (!planPublicId) continue;
    const slotKey = `${category}|${planPublicId}`;
    if (count > (out[slotKey] ?? 0)) out[slotKey] = count;
  }
  return out;
}
