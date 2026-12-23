export type KitchenCounts = { tiffins: number; households: number };

/** 4,789 -> "4,700+", 385 -> "380+", 42 -> "42": a figure that stays true between refreshes and ignores a few test accounts. */
export function roundedCount(n: number): string {
  if (n < 100) return String(n);
  const step = n < 1000 ? 10 : 100;
  return `${(Math.floor(n / step) * step).toLocaleString("en-CA")}+`;
}
