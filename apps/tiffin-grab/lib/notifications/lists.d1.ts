import { and, count, desc, isNotNull, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { epochBoundsWhere } from "@/lib/list/default-month.pure";
import { pageOrderD1 } from "@/lib/list/page-order.d1";

// Group-backed lists are rewritten from the group on every sync, so edits here would be lost.
export const notGroupBacked = (db: Db) =>
  notInArray(
    s.contactList.id,
    db.select({ id: s.customerGroups.contactListPublicId }).from(s.customerGroups).where(isNotNull(s.customerGroups.contactListPublicId)),
  );

const CONTACT_LIST_SORT = {
  name: s.contactList.name,
  memberCount: s.contactList.memberCount,
  createdAt: s.contactList.createdAt,
} as const;
export type ContactListSortColumn = keyof typeof CONTACT_LIST_SORT;
export const CONTACT_LIST_SORT_COLUMNS = Object.keys(CONTACT_LIST_SORT) as ContactListSortColumn[];

export async function contactListStats(db: Db, dates: { from?: string; to?: string }) {
  const where = and(notGroupBacked(db), epochBoundsWhere(s.contactList.createdAt, dates));
  const [[{ n: lists }], [{ total: contacts }]] = await Promise.all([
    db.select({ n: count() }).from(s.contactList).where(where),
    db.select({ total: sql<number>`cast(coalesce(sum(${s.contactList.memberCount}), 0) as int)` }).from(s.contactList).where(where),
  ]);
  return { lists, contacts };
}

export async function listContactLists(db: Db, opts: { filter: SQL | undefined; sort: { column: ContactListSortColumn; dir: "asc" | "desc" }; size: number; offset: number }) {
  const where = and(notGroupBacked(db), opts.filter);
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        publicId: s.contactList.id,
        name: s.contactList.name,
        consentSource: s.contactList.consentSource,
        consentAt: s.contactList.consentAt,
        consentNote: s.contactList.consentNote,
        memberCount: s.contactList.memberCount,
        segmentDef: s.contactList.segmentDef,
        createdAt: s.contactList.createdAt,
      })
      .from(s.contactList)
      .where(where)
      .orderBy(...pageOrderD1(opts.sort.dir, CONTACT_LIST_SORT[opts.sort.column], s.contactList.id))
      .limit(opts.size)
      .offset(opts.offset),
    db.select({ n: count() }).from(s.contactList).where(where),
  ]);
  return { rows, total: Number(totalRow?.n ?? 0) };
}

const CAMPAIGN_SORT = {
  name: s.campaign.name,
  status: s.campaign.status,
  createdAt: s.campaign.createdAt,
} as const;
export type CampaignSortColumn = keyof typeof CAMPAIGN_SORT;
export const CAMPAIGN_SORT_COLUMNS = Object.keys(CAMPAIGN_SORT) as CampaignSortColumn[];

/** Marketing campaigns only: system campaigns (menu reminder) live on their own tab. */
export async function listCampaigns(db: Db, opts: { filter: SQL | undefined; sort: { column: CampaignSortColumn; dir: "asc" | "desc" }; size: number; offset: number }) {
  const where = and(opts.filter, isNull(s.campaign.systemKey));
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        publicId: s.campaign.id,
        name: s.campaign.name,
        channels: s.campaign.channels,
        status: s.campaign.status,
        scheduledAt: s.campaign.scheduledAt,
        sentAt: s.campaign.sentAt,
        counts: s.campaign.counts,
        createdAt: s.campaign.createdAt,
      })
      .from(s.campaign)
      .where(where)
      .orderBy(...pageOrderD1(opts.sort.dir, CAMPAIGN_SORT[opts.sort.column], s.campaign.id))
      .limit(opts.size)
      .offset(opts.offset),
    db.select({ n: count() }).from(s.campaign).where(where),
  ]);
  return { rows, total: Number(totalRow?.n ?? 0) };
}

export async function listSystemCampaigns(db: Db) {
  return db
    .select({ publicId: s.campaign.id, name: s.campaign.name, sentAt: s.campaign.sentAt, counts: s.campaign.counts })
    .from(s.campaign)
    .where(isNotNull(s.campaign.systemKey));
}

export async function listContactListChoices(db: Db) {
  return db
    .select({
      publicId: s.contactList.id,
      name: s.contactList.name,
      consentSource: s.contactList.consentSource,
      consentAt: s.contactList.consentAt,
      memberCount: s.contactList.memberCount,
    })
    .from(s.contactList)
    .orderBy(desc(s.contactList.createdAt));
}
