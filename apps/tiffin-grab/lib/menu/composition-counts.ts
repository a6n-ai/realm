/** TU per row, by category, in pack order: the first is the category's pick TU. */
export function tuSlotsByCategory(items: { category: string; tuAmount: number }[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const i of items) out.set(i.category, [...(out.get(i.category) ?? []), i.tuAmount]);
  return out;
}

/**
 * The meal's own counts: order.categoryCounts minus its add-ons. Swaps only ever use the meal's
 * rows: an add-on is picked from the menu, never swapped, and never counts as a swappable item.
 */
export function countsWithoutAddons(counts: Record<string, number>, addons: { category: string }[]): Record<string, number> {
  const out = { ...counts };
  for (const a of addons) if (out[a.category] != null) out[a.category] = Math.max(0, out[a.category]! - 1);
  return out;
}

/** The meal size's category counts plus one per add-on qty — what order.categoryCounts stores. */
export function countsWithAddons(base: Record<string, number>, addons: { category: string; qty: number }[]): Record<string, number> {
  const out = { ...base };
  for (const a of addons) out[a.category] = (out[a.category] ?? 0) + a.qty;
  return out;
}
