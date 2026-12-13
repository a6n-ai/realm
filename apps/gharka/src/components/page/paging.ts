import { useConsoleRouter } from "@foundry/ui/admin/router";

/** One page of a list already in the browser. A page past the end (after a filter or search) shows the last one. */
export function pageOf<T>(rows: T[], page: unknown, size = 25) {
  const last = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(last, Math.max(1, Math.floor(Number(page)) || 1));
  const offset = (at - 1) * size;
  return { page: at, pages: last, offset, rows: rows.slice(offset, offset + size), hasNext: at < last };
}

/** The page named by `?page=`: give `rows` and `offset` to ResourceTable, `page` and `pages` to Pager. */
export const usePaged = <T>(rows: T[]) => pageOf(rows, useConsoleRouter().useSearch().page);

/** A list route's validateSearch: ?q=, ?page= and the named filters, anything else dropped. */
export function listSearch<K extends string = never>(s: Record<string, unknown>, ...filters: K[]): { q?: string; page?: number } & Partial<Record<K, string>> {
  const out: Record<string, string | number> = {};
  for (const key of ["q", ...filters]) {
    const v = s[key];
    if (typeof v === "string" && v) out[key] = v.slice(0, 100);
  }
  if (Number(s.page) > 1) out.page = Math.floor(Number(s.page));
  return out as { q?: string; page?: number } & Partial<Record<K, string>>;
}

/** For a list already in the browser: `text` is what ?q= looks in, `match` one test per filter key. */
export function filterRows<T>(rows: T[], search: object, text: (row: T) => (string | null | undefined)[], match: Record<string, (row: T, value: string) => boolean> = {}): T[] {
  const s = search as Record<string, unknown>;
  const needle = String(s.q ?? "").trim().toLowerCase();
  return rows.filter(
    (row) =>
      (!needle || text(row).some((t) => t?.toLowerCase().includes(needle))) &&
      Object.entries(match).every(([key, test]) => !s[key] || test(row, String(s[key]))),
  );
}
