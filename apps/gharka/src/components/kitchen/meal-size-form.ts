export const round2 = (n: number) => Math.round(n * 100) / 100;

/** One -/+ press; a step that would leave the allowed range keeps the value. */
export function stepBy(value: string, delta: number, max: number) {
  const next = round2((Number(value) || 0) + delta);
  return next < 0.01 || next > max ? value : String(next);
}

export const servingsText = (n: number) => `${n} ${n === 1 ? "serving" : "servings"}`;

export const conversionText = (perGu: number) => (perGu < 1 && Number.isInteger(1 / perGu) ? `${1 / perGu} GU = 1 full serving` : `1 GU = ${servingsText(perGu)}`);

/** Puts a newly switched on meal in category order, leaving the order of the others alone. */
export function addInOrder<T extends { category: string }>(items: T[], item: T, order: string[]) {
  const at = items.findIndex((i) => order.indexOf(i.category) > order.indexOf(item.category));
  return at < 0 ? [...items, item] : [...items.slice(0, at), item, ...items.slice(at)];
}
