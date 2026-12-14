// Client-safe: no db imports.

export function slugKey(name: string, taken: ReadonlySet<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "size";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
}

/** Scales are in hundredths. The closest to 1.00 wins, the earliest on a tie. */
export function defaultSize<T extends { scale: number }>(sizes: readonly T[]): T | undefined {
  return sizes.reduce<T | undefined>((best, s) => (!best || Math.abs(s.scale - 100) < Math.abs(best.scale - 100) ? s : best), undefined);
}

export const plateWidth = (scale: number) => Math.min(112, Math.max(56, Math.round((80 * scale) / 100)));
