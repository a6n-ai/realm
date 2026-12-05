export type MealCount<K> = { dishId: K; chosen: number; auto: number };

/** `dishesInMenuOrder` is the list this order may eat. Meals nobody chose spread evenly, extras to the first dishes. */
export function splitMeals<K>(units: number, dishesInMenuOrder: readonly K[], chosen: ReadonlyMap<K, number>): MealCount<K>[] {
  const n = dishesInMenuOrder.length;
  if (n === 0) return [];
  const picked = dishesInMenuOrder.map((id) => chosen.get(id) ?? 0);
  const missing = Math.max(0, units - picked.reduce((sum, q) => sum + q, 0));
  return dishesInMenuOrder.map((dishId, i) => ({ dishId, chosen: picked[i]!, auto: Math.floor(missing / n) + (i < missing % n ? 1 : 0) }));
}
