/** How far a sync is through the products, read from the "(3/17)" its log lines carry; null before the first product. */
export function syncProgress(lines: { text: string }[]): { done: number; total: number } | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /\((\d+)\/(\d+)\)/.exec(lines[i]!.text);
    if (m) return { done: Number(m[1]), total: Number(m[2]) };
  }
  return null;
}
