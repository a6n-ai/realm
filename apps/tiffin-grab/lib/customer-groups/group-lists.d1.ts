import { ValidationError, normalizeAddress } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks, commit } from "@/lib/menu/batch.d1";
import { assertOldEngineOpen } from "@/lib/relay/old-engine-gate.pure";
import { addContactListMembers, createContactList } from "@/lib/notifications/engine/contact-list-routes.d1";
import { createCampaign, setCampaignContent } from "@/lib/notifications/engine/campaign-routes.d1";
import { DEFAULT_GRANT_REASON, walletCreditedEmailDraft } from "@/lib/notifications/wallet-credited-copy.d1";
import { claimGroupContactList, coinsAction, recordEmailAction } from "./customer-groups.service.d1";

const log = createLogger("customer-groups");

// Contact lists and campaigns are global like the groups: what is scoped is who a staff member may add to a group, and that happened already.
const emailable = <T extends { notifyEmail: boolean | null; email: string | null }>(xs: T[]) => xs.filter((u) => u.notifyEmail && u.email?.trim());

async function groupById(db: Db, id: string) {
  const [g] = await db.select().from(s.customerGroups).where(eq(s.customerGroups.id, id));
  if (!g) throw new ValidationError("Group not found");
  return g;
}

const recountList = (db: Db, listId: string) =>
  db.update(s.contactList).set({ memberCount: sql`(select count(*) from ${s.contactListMember} where ${s.contactListMember.listId} = ${listId})`, updatedAt: Date.now() } as never).where(eq(s.contactList.id, listId));

// A fresh list per send, so removed members and later opt-outs are never reached.
async function buildSendList(db: Db, name: string, note: string, people: { name: string | null; email: string | null; notifyEmail: boolean | null }[]) {
  const ok = emailable(people);
  if (ok.length === 0) throw new ValidationError("No members with email to send to");
  const { publicId } = await createContactList(db, { name, consentSource: "purchase", consentAt: Date.now(), consentNote: note });
  for (const slice of chunks(ok)) {
    const res = await addContactListMembers(db, publicId, slice.map((u) => ({ name: u.name?.trim() || u.email!.trim(), email: u.email!.trim() })));
    if ("error" in res) throw new Error(res.error);
  }
  return publicId;
}

/**
 * Keeps the group's contact list equal to its current emailable members, so the campaign audience picker can offer the group as a list.
 * Members are replaced wholesale in one batch: removals and opt-outs drop off, and a concurrent sync converges on the same set.
 */
export async function syncGroupContactList(db: Db, groupId: string): Promise<{ contactListPublicId: string }> {
  const group = await groupById(db, groupId);
  const listName = `Customer group · ${group.name}`;
  let listId = group.contactListPublicId;
  let [list] = listId ? await db.select({ id: s.contactList.id, name: s.contactList.name }).from(s.contactList).where(eq(s.contactList.id, listId)) : [];
  if (!list) {
    // First sync, or the list was deleted out from under the group.
    const created = await createContactList(db, { name: listName, consentSource: "purchase", consentAt: Date.now(), consentNote: `Customer group ${group.id}` });
    if (await claimGroupContactList(db, group.id, listId ?? null, created.publicId)) listId = created.publicId;
    else {
      // A concurrent sync won; discard our empty list.
      await db.delete(s.contactList).where(eq(s.contactList.id, created.publicId));
      listId = (await groupById(db, groupId)).contactListPublicId!;
    }
    [list] = await db.select({ id: s.contactList.id, name: s.contactList.name }).from(s.contactList).where(eq(s.contactList.id, listId));
  }
  const id = list!.id;

  const people = emailable(
    await db
      .select({ name: s.users.name, email: s.users.email, notifyEmail: s.users.notifyEmail })
      .from(s.customerGroupMembers)
      .innerJoin(s.users, eq(s.users.id, s.customerGroupMembers.userId))
      .where(and(eq(s.customerGroupMembers.groupId, group.id), ne(s.users.status, "deleted"))),
  );
  const desired = new Map(people.map((u) => [normalizeAddress(u.email!), u]));
  const current = await db.select({ id: s.contactListMember.id, email: s.contactListMember.email }).from(s.contactListMember).where(eq(s.contactListMember.listId, id));
  const have = new Set(current.map((m) => m.email));
  const extra = current.filter((m) => !m.email || !desired.has(m.email)).map((m) => m.id);
  const missing = [...desired].filter(([email]) => !have.has(email));

  const stmts = [
    ...(list!.name !== listName ? [db.update(s.contactList).set({ name: listName } as never).where(eq(s.contactList.id, id))] : []),
    ...chunks(extra, 90).map((slice) => db.delete(s.contactListMember).where(inArray(s.contactListMember.id, slice))),
    // Four columns per row: 20 rows stay well under D1's 100 bound parameters.
    ...chunks(missing, 20).map((slice) => db.insert(s.contactListMember).values(slice.map(([email, u]) => ({ listId: id, email, name: u.name?.trim() || email, vars: {} }))).onConflictDoNothing()),
    recountList(db, id),
  ];
  await commit(db, stmts, () => new Error("group contact list sync failed"));
  return { contactListPublicId: id };
}

/**
 * Resyncs every group containing the user, and drops them from the one-off "email awarded members" lists
 * when they are no longer emailable; call after anything that changes their notifyEmail, email or status.
 * Awarded lists are pruned by the user's award, not their current membership, and even if a group sync throws.
 */
export async function syncGroupsForUser(db: Db, userId: string): Promise<void> {
  const groups = await db.select({ id: s.customerGroups.id }).from(s.customerGroupMembers).innerJoin(s.customerGroups, eq(s.customerGroups.id, s.customerGroupMembers.groupId)).where(eq(s.customerGroupMembers.userId, userId));
  const failures: unknown[] = [];
  for (const g of groups) {
    try {
      await syncGroupContactList(db, g.id);
    } catch (e) {
      log.error({ groupId: g.id, err: e }, "group contact list sync failed");
      failures.push(e);
    }
  }
  try {
    await pruneAwardedLists(db, userId);
  } catch (e) {
    failures.push(e);
  }
  if (failures.length) throw failures[0];
}

// Removal only: the one-off list is a snapshot, but it must never mail someone who has since opted out or left.
export async function pruneAwardedLists(db: Db, userId: string): Promise<void> {
  const a = s.customerGroupActions;
  const awardedActions = await db
    .select({ id: a.id })
    .from(a)
    .where(and(eq(a.kind, "coins"), sql`exists (select 1 from json_each(json_extract(${a.result}, '$.awardedUserIds')) where value = ${userId})`));
  if (awardedActions.length === 0) return;
  const emails = await db
    .select({ fromAction: sql<string>`json_extract(${a.params}, '$.fromAction')`, listId: sql<string>`json_extract(${a.params}, '$.listPublicId')` })
    .from(a)
    .where(and(eq(a.kind, "email"), sql`json_extract(${a.params}, '$.fromAction') in (select value from json_each(${JSON.stringify(awardedActions.map((x) => x.id))}))`));
  for (const e of emails) {
    try {
      const { awarded } = await coinsAction(db, e.fromAction);
      const [list] = await db.select({ id: s.contactList.id }).from(s.contactList).where(eq(s.contactList.id, e.listId));
      if (!list) continue;
      const people = awarded.length
        ? emailable(await db.select({ email: s.users.email, notifyEmail: s.users.notifyEmail }).from(s.users).where(and(sql`${s.users.id} in (select value from json_each(${JSON.stringify(awarded)}))`, ne(s.users.status, "deleted"))))
        : [];
      const keep = people.map((u) => normalizeAddress(u.email!));
      await commit(db, [
        db.delete(s.contactListMember).where(and(eq(s.contactListMember.listId, list.id), sql`${s.contactListMember.email} is not null and ${s.contactListMember.email} not in (select value from json_each(${JSON.stringify(keep)}))`)),
        recountList(db, list.id),
      ], () => new Error("could not prune awarded list"));
    } catch (err) {
      log.error({ listId: e.listId, err }, "could not prune awarded list");
    }
  }
}

/** ponytail: re-syncs every group per campaign page view; fine for dozens of groups, sync only stale ones if it grows. Returns the groups that failed. */
export async function syncAllGroupContactLists(db: Db): Promise<string[]> {
  const groups = await db.select({ id: s.customerGroups.id }).from(s.customerGroups);
  const failed: string[] = [];
  for (const g of groups) {
    try {
      await syncGroupContactList(db, g.id);
    } catch (e) {
      log.error({ groupId: g.id, err: e }, "group contact list sync failed");
      failed.push(g.id);
    }
  }
  return failed;
}

/**
 * Resyncs the groups behind a campaign's audience lists right before a send/schedule. Returns the names of groups
 * that could not be synced; the caller must refuse, since a stale list can still hold an opted-out member.
 */
export async function staleGroupsForCampaign(db: Db, campaignId: string): Promise<string[]> {
  const [c] = await db.select({ audience: s.campaign.audience }).from(s.campaign).where(eq(s.campaign.id, campaignId));
  const listIds = (c?.audience as { listIds?: string[] } | null)?.listIds ?? [];
  if (listIds.length === 0) return [];
  const groups = await db
    .select({ id: s.customerGroups.id, name: s.customerGroups.name })
    .from(s.customerGroups)
    .where(sql`${s.customerGroups.contactListPublicId} in (select value from json_each(${JSON.stringify(listIds)}))`);
  const stale: string[] = [];
  for (const g of groups) {
    try {
      await syncGroupContactList(db, g.id);
    } catch (e) {
      log.error({ groupId: g.id, err: e }, "group contact list sync failed before send");
      stale.push(g.name);
    }
  }
  return stale;
}

export async function emailGroup(db: Db, groupId: string, actorId: string | null): Promise<{ campaignPublicId: string }> {
  assertOldEngineOpen(null);
  const { contactListPublicId: listId } = await syncGroupContactList(db, groupId);
  const group = await groupById(db, groupId);
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(s.contactListMember).where(eq(s.contactListMember.listId, listId));
  if (n === 0) throw new ValidationError("No members with email to send to");
  const { publicId } = await createCampaign(db, { name: `${group.name} email`, channels: ["email"], audience: { listIds: [listId] } });
  await recordEmailAction(db, group.id, { listPublicId: listId }, publicId, actorId);
  return { campaignPublicId: publicId };
}

export async function emailAwardedMembers(db: Db, actionId: string, actorId: string | null): Promise<{ campaignPublicId: string }> {
  assertOldEngineOpen(null);
  const { action, awarded } = await coinsAction(db, actionId);
  const group = await groupById(db, action.groupId);
  const people = awarded.length
    ? await db.select({ name: s.users.name, email: s.users.email, notifyEmail: s.users.notifyEmail }).from(s.users).where(sql`${s.users.id} in (select value from json_each(${JSON.stringify(awarded)}))`)
    : [];
  const listId = await buildSendList(db, `${group.name} coins ${actionId}`, `Customer group ${group.id} action ${actionId}`, people);
  const { publicId } = await createCampaign(db, { name: `${group.name} coins email`, channels: ["email"], audience: { listIds: [listId] } });
  const params = action.params as { coins: number; memo?: string | null };
  const draft = await walletCreditedEmailDraft(db, params.coins, params.memo?.trim() || DEFAULT_GRANT_REASON);
  const content = await setCampaignContent(db, publicId, { channel: "email", locale: "en", ...draft });
  if ("error" in content) throw new Error(content.error);
  await recordEmailAction(db, group.id, { fromAction: actionId, listPublicId: listId }, publicId, actorId);
  return { campaignPublicId: publicId };
}
