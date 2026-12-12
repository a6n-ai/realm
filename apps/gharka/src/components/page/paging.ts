import { useConsoleRouter } from "@foundry/ui/admin/router";

/** One page of a list already in the browser. A page past the end (after a filter or search) shows the last one. */
export function pageOf<T>(rows: T[], page: unknown, size = 25) {
  const last = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(last, Math.max(1, Math.floor(Number(page)) || 1));
  const offset = (at - 1) * size;
  return { page: at, offset, rows: rows.slice(offset, offset + size), hasNext: at < last };
}

/** The page named by `?page=`: give `rows` and `offset` to ResourceTable, `page` and `hasNext` to Pager. */
export const usePaged = <T>(rows: T[]) => pageOf(rows, useConsoleRouter().useSearch().page);
