import { eq } from "drizzle-orm";
import { columnResolver, conditionToSql } from "@foundry/database";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { listContactListMembers } from "@relay/engine";
import { db } from "@/db/client";
import { contactList } from "@/db/schema";
import { withListDates } from "@/lib/list/default-month";
import { campaignDeps } from "@/lib/notifications/deps";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { CONTACT_LISTS_SPEC } from "./list-specs";
import { CONTACT_LIST_SORT_COLUMNS, listContactLists, type ContactListSortColumn } from "./lists";

export async function contactListsPageData(search: Record<string, string | undefined>) {
  const sp = await withListDates(search);
  const sort: SortState<ContactListSortColumn> = parseSort(sp, CONTACT_LIST_SORT_COLUMNS, { column: "createdAt", dir: "desc" });
  const { condition, page } = parseFilterState(CONTACT_LISTS_SPEC, sp);
  const filter = conditionToSql(condition, columnResolver({ name: contactList.name, consentSource: contactList.consentSource, createdAt: contactList.createdAt }));
  const [{ rows, total }, { timezone }] = await Promise.all([
    listContactLists({ filter, sort, size: page.size, offset: pageOffset(page.page, page.size) }),
    getAppSettings(),
  ]);
  return {
    rows: rows.map(({ segmentDef, ...r }) => ({ ...r, isSegment: segmentDef != null })),
    sort,
    total,
    page: page.page,
    size: page.size,
    timeZone: timezone,
  };
}

export async function contactListPageData(publicId: string) {
  const [[list], { timezone }] = await Promise.all([
    db
      .select({
        name: contactList.name,
        consentSource: contactList.consentSource,
        consentAt: contactList.consentAt,
        consentNote: contactList.consentNote,
        memberCount: contactList.memberCount,
      })
      .from(contactList)
      .where(eq(contactList.publicId, publicId)),
    getAppSettings(),
  ]);
  if (!list) return null;
  const members = await listContactListMembers(campaignDeps, publicId);
  return members && { publicId, list, members, timeZone: timezone };
}
