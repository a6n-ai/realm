// "N needed" hint for the menu builder: the most rows any one meal size has in a (category, plan) slot.
// Keyed by slot because sizes and items can target different plans.
export function maxQtyBySlot(
  items: { mealSizeId: bigint; category: string; planId: bigint }[],
  planPublicById: Map<bigint, string>,
): Record<string, number> {
  const perMealSize = new Map<string, number>();
  for (const i of items) {
    const key = `${i.mealSizeId}:${i.category}:${i.planId}`;
    perMealSize.set(key, (perMealSize.get(key) ?? 0) + 1);
  }
  const out: Record<string, number> = {};
  for (const [key, count] of perMealSize) {
    const [, category, planIdStr] = key.split(":");
    const planPublicId = planPublicById.get(BigInt(planIdStr));
    if (!planPublicId) continue;
    const slotKey = `${category}|${planPublicId}`;
    if (count > (out[slotKey] ?? 0)) out[slotKey] = count;
  }
  return out;
}
