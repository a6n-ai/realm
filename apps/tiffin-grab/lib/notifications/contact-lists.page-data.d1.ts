import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import type { Db } from "@/db/d1/client";
import { withListDatesD1 } from "@/lib/list/default-month.d1";
import type { RelayClient } from "@/lib/relay/client";
import { getContactList, listContactLists, type ContactListRow } from "@/lib/relay/lists.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { CONTACT_LISTS_SPEC } from "./list-specs";

export const CONTACT_LIST_SORT_COLUMNS = ["name", "memberCount", "createdAt"] as const;
export type ContactListSortColumn = (typeof CONTACT_LIST_SORT_COLUMNS)[number];
type Search = Record<string, string | undefined>;

const compare = (a: ContactListRow, b: ContactListRow, by: ContactListSortColumn) =>
  by === "name" ? a.name.localeCompare(b.name) : a[by] - b[by];

/** The page and its totals from one read of Relay, which returns an app's lists whole: there are tens of them, not thousands. */
export async function contactListsPageData(db: Db, relay: RelayClient, search: Search, now = Date.now()) {
  const [{ timezone }, all] = await Promise.all([getAppSettingsD1(db, now), listContactLists(db, relay)]);
  const sp = withListDatesD1(search, timezone, now);
  const sort: SortState<ContactListSortColumn> = parseSort(sp, CONTACT_LIST_SORT_COLUMNS, { column: "createdAt", dir: "desc" });
  const { page, q } = parseFilterState(CONTACT_LISTS_SPEC, sp);

  // Epoch ms by now, or absent for an open end.
  const [from, to] = [Number(sp.from ?? -Infinity), Number(sp.to ?? Infinity)];
  const inDates = all.filter((l) => l.createdAt >= from && l.createdAt <= to);
  const words = q.toLowerCase().split(" ").filter(Boolean);
  const found = inDates
    .filter((l) => (!sp.consentSource || l.consentSource === sp.consentSource) && words.every((w) => l.name.toLowerCase().includes(w)))
    .sort((a, b) => compare(a, b, sort.column) * (sort.dir === "asc" ? 1 : -1) || a.publicId.localeCompare(b.publicId));
  const start = pageOffset(page.page, page.size);
  return {
    stats: { lists: inDates.length, contacts: inDates.reduce((n, l) => n + l.memberCount, 0) },
    table: { rows: found.slice(start, start + page.size), sort, total: found.length, page: page.page, size: page.size, timeZone: timezone },
  };
}

export async function contactListPageData(db: Db, relay: RelayClient, id: string, page: { after?: string; q?: string } = {}) {
  const [found, { timezone }] = await Promise.all([getContactList(db, relay, id, page), getAppSettingsD1(db)]);
  return found && { publicId: id, ...found, q: page.q ?? "", paged: Boolean(page.after), timeZone: timezone };
}
