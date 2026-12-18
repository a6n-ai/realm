import { eq } from "drizzle-orm";
import { columnResolver, conditionToSql } from "@foundry/database";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { withListDatesD1 } from "@/lib/list/default-month.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { listContactListMembers } from "./engine/contact-list-routes.d1";
import { CONTACT_LISTS_SPEC } from "./list-specs";
import { CONTACT_LIST_SORT_COLUMNS, listContactLists, type ContactListSortColumn } from "./lists.d1";

export async function contactListsPageData(db: Db, search: Record<string, string | undefined>, now = Date.now()) {
  const { timezone } = await getAppSettingsD1(db, now);
  const sp = withListDatesD1(search, timezone, now);
  const sort: SortState<ContactListSortColumn> = parseSort(sp, CONTACT_LIST_SORT_COLUMNS, { column: "createdAt", dir: "desc" });
  const { condition, page } = parseFilterState(CONTACT_LISTS_SPEC, sp);
  const filter = conditionToSql(condition, columnResolver({ name: s.contactList.name, consentSource: s.contactList.consentSource, createdAt: s.contactList.createdAt }, "sqlite"));
  const { rows, total } = await listContactLists(db, { filter, sort, size: page.size, offset: pageOffset(page.page, page.size) });
  return {
    rows: rows.map(({ segmentDef, ...r }) => ({ ...r, isSegment: segmentDef != null })),
    sort,
    total,
    page: page.page,
    size: page.size,
    timeZone: timezone,
  };
}

export async function contactListPageData(db: Db, id: string) {
  const [[list], { timezone }] = await Promise.all([
    db
      .select({
        name: s.contactList.name,
        consentSource: s.contactList.consentSource,
        consentAt: s.contactList.consentAt,
        consentNote: s.contactList.consentNote,
        memberCount: s.contactList.memberCount,
      })
      .from(s.contactList)
      .where(eq(s.contactList.id, id)),
    getAppSettingsD1(db),
  ]);
  if (!list) return null;
  const members = await listContactListMembers(db, id);
  return members && { publicId: id, list, members, timeZone: timezone };
}
