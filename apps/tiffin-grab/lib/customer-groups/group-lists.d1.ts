import { ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { htmlToText } from "@relay/email/text";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { DEFAULT_GRANT_REASON, walletCreditedEmailDraft } from "@/lib/notifications/wallet-credited-copy.d1";
import { countAudience, recipientsOf } from "@/lib/relay/audience.d1";
import { audienceValue, emptySelection } from "@/lib/relay/audience-value";
import type { RelayClient } from "@/lib/relay/client";
import { REPLACE_MAX, toMember } from "@/lib/relay/list-members.pure";
import { coinsAction, grantSourceId, recordEmailAction } from "./customer-groups.service.d1";

const log = createLogger("customer-groups");

// Relay holds a list for each customer group and for each coin grant. Who is in a group comes from our orders, so we
// write these lists whole and nobody edits them by hand. Groups are global: what is scoped is who staff may add to one.

const NAME_MAX = 80;
const named = (name: string, suffix: string) => `${name.trim().slice(0, NAME_MAX - suffix.length - 1).trim()} ${suffix}`;
const NO_ONE = "No members to email. A member needs an email, a paid order and email updates on.";

async function groupById(db: Db, id: string) {
  const [g] = await db.select().from(s.customerGroups).where(eq(s.customerGroups.id, id));
  if (!g) throw new ValidationError("Group not found");
  return g;
}

type Owner = { groupId: string } | { actionId: string };
const ownedBy = (o: Owner) => ("groupId" in o ? eq(s.relayLists.groupId, o.groupId) : eq(s.relayLists.actionId, o.actionId));

const rowFor = async (db: Db, owner: Owner) =>
  (await db.select({ listId: s.relayLists.listId }).from(s.relayLists).where(ownedBy(owner)))[0]?.listId ?? null;

const isGone = (e: unknown) => e instanceof Error && e.message === "not found";

/** The owner's list in Relay, made when there is none. Two first syncs at once end with one list: the unique owner decides. */
async function ownList(db: Db, relay: RelayClient, owner: Owner, name: string, note: string): Promise<string> {
  const known = await rowFor(db, owner);
  if (known) {
    try {
      const list = await relay.getSegment(known);
      if (list.name !== name) await relay.updateSegment(known, { name });
      return known;
    } catch (e) {
      if (!isGone(e)) throw e;
      // Someone deleted it in Relay.
      await db.delete(s.relayLists).where(eq(s.relayLists.listId, known));
    }
  }

  const claim = async (listId: string) =>
    (await db.insert(s.relayLists).values({ listId, consentAt: Date.now(), ...owner } as never).onConflictDoNothing().returning({ id: s.relayLists.id })).length > 0;

  // A list with this name that nothing here holds is the one copied over from our old tables.
  const [lists, held] = await Promise.all([relay.listSegments(), db.select({ listId: s.relayLists.listId }).from(s.relayLists)]);
  const taken = new Set(held.map((h) => h.listId));
  const copied = lists.find((l) => l.name === name && !taken.has(l.id));
  if (copied && (await claim(copied.id))) return copied.id;

  const created = await relay.createSegment({ name, consentSource: "purchase", consentNote: note });
  if (await claim(created.id)) return created.id;
  await relay.deleteSegment(created.id);
  const winner = await rowFor(db, owner);
  if (!winner) throw new Error("contact list could not be saved");
  return winner;
}

async function fill(db: Db, relay: RelayClient, listId: string, userIds: string[]): Promise<number> {
  const rows = (await recipientsOf(db, userIds)).flatMap(
    (r) => toMember({ email: r.email, name: [r.firstName, r.lastName].filter(Boolean).join(" ") }, r.consentAt) ?? [],
  );
  if (rows.length > REPLACE_MAX) throw new Error(`more than ${REPLACE_MAX} people in one list`);
  await relay.replaceMembers(listId, rows);
  return rows.length;
}

/** Makes the group's Relay list hold exactly its members who may be emailed now. */
export async function syncGroupContactList(db: Db, relay: RelayClient, groupId: string): Promise<{ listId: string; members: number }> {
  const group = await groupById(db, groupId);
  const listId = await ownList(db, relay, { groupId }, named(group.name, "(customer group)"), "Kept up to date by Tiffin Grab from the customer group");
  const rows = await db
    .select({ id: s.users.id })
    .from(s.customerGroupMembers)
    .innerJoin(s.users, eq(s.users.id, s.customerGroupMembers.userId))
    .where(and(eq(s.customerGroupMembers.groupId, groupId), ne(s.users.status, "deleted")));
  return { listId, members: await fill(db, relay, listId, rows.map((r) => r.id)) };
}

/** The Relay list of everyone a coin grant paid. */
export async function syncAwardedList(db: Db, relay: RelayClient, actionId: string): Promise<{ listId: string; members: number }> {
  const { action, awarded } = await coinsAction(db, actionId);
  const group = await groupById(db, action.groupId);
  const day = new Date(Number(action.createdAt)).toISOString().slice(0, 10);
  const { coins } = action.params as { coins: number };
  const name = named(group.name, `${coins} coins ${day} (got coins)`);
  const listId = await ownList(db, relay, { actionId }, name, `Kept up to date by Tiffin Grab from coin grant ${actionId}`);
  return { listId, members: await fill(db, relay, listId, awarded) };
}

/**
 * Resyncs every list the person is on. Call after anything that changes their email, their status or whether they take
 * email. One failure does not stop the rest; the first is thrown at the end.
 */
export async function syncGroupsForUser(db: Db, relay: () => RelayClient, userId: string): Promise<void> {
  const [groups, linked] = await Promise.all([
    db.select({ id: s.customerGroupMembers.groupId }).from(s.customerGroupMembers).where(eq(s.customerGroupMembers.userId, userId)),
    db
      .select({ id: s.customerGroupActions.id, result: s.customerGroupActions.result })
      .from(s.relayLists)
      .innerJoin(s.customerGroupActions, eq(s.customerGroupActions.id, s.relayLists.actionId)),
  ]);
  const sources = JSON.stringify(linked.map((l) => grantSourceId(l.id, userId)));
  const paid = linked.length
    ? await db
        .select({ sourceId: s.walletLedger.sourceId })
        .from(s.walletLedger)
        .where(and(eq(s.walletLedger.sourceType, "manual_broadcast"), sql`${s.walletLedger.sourceId} in (select value from json_each(${sources}))`))
    : [];
  const paidBy = new Set(paid.map((p) => p.sourceId));
  // Grants moved from the old database carry their own list of people instead of ledger rows.
  const grants = linked.filter((l) => paidBy.has(grantSourceId(l.id, userId)) || (l.result as { awardedUserIds?: string[] }).awardedUserIds?.includes(userId));
  const work = [
    ...groups.map((g) => () => syncGroupContactList(db, relay(), g.id)),
    ...grants.map((g) => () => syncAwardedList(db, relay(), g.id)),
  ];
  const failures: unknown[] = [];
  for (const run of work) {
    try {
      await run();
    } catch (e) {
      log.error({ err: e }, "customer group list sync failed");
      failures.push(e);
    }
  }
  if (failures.length) throw failures[0];
}

/** Every group's list, so new paid orders reach them too. Returns how many failed. */
export async function syncAllGroupContactLists(db: Db, relay: RelayClient): Promise<{ groups: number; failed: number }> {
  const groups = await db.select({ id: s.customerGroups.id }).from(s.customerGroups);
  let failed = 0;
  for (const g of groups) {
    try {
      await syncGroupContactList(db, relay, g.id);
    } catch (e) {
      failed += 1;
      log.error({ groupId: g.id, err: e }, "customer group list sync failed");
    }
  }
  return { groups: groups.length, failed };
}

/**
 * Names of the groups an old campaign would mail through our own list tables. Those copies are no longer kept in step
 * with the group, so they can hold someone who has since opted out: the caller must refuse.
 */
export async function staleGroupsForCampaign(db: Db, campaignId: string): Promise<string[]> {
  const [c] = await db.select({ audience: s.campaign.audience }).from(s.campaign).where(eq(s.campaign.id, campaignId));
  const listIds = (c?.audience as { listIds?: string[] } | null)?.listIds ?? [];
  if (listIds.length === 0) return [];
  const groups = await db
    .select({ name: s.customerGroups.name })
    .from(s.customerGroups)
    .where(sql`${s.customerGroups.contactListPublicId} in (select value from json_each(${JSON.stringify(listIds)}))`);
  return groups.map((g) => g.name);
}

/** A draft in Relay for the whole group. Relay asks us for the members when it sends, so later joiners and leavers count. */
export async function emailGroup(db: Db, relay: RelayClient, groupId: string, actorId: string | null): Promise<{ campaignId: string }> {
  const group = await groupById(db, groupId);
  const audienceQuery = audienceValue({ ...emptySelection(), groups: [groupId] });
  if ((await countAudience(db, audienceQuery)) === 0) throw new ValidationError(NO_ONE);
  const { id } = await relay.createCampaign({ name: named(group.name, "email") });
  await relay.updateCampaign(id, { audienceKind: "hook", audienceQuery });
  await recordEmailAction(db, groupId, { audience: "group" }, id, actorId);
  return { campaignId: id };
}

/** A draft in Relay for the people a coin grant paid, already filled with the coins email. */
export async function emailAwardedMembers(db: Db, relay: RelayClient, actionId: string, actorId: string | null): Promise<{ campaignId: string }> {
  const { listId, members } = await syncAwardedList(db, relay, actionId);
  if (members === 0) throw new ValidationError(NO_ONE);
  const { action } = await coinsAction(db, actionId);
  const group = await groupById(db, action.groupId);
  const params = action.params as { coins: number; memo?: string | null };
  const draft = await walletCreditedEmailDraft(db, params.coins, params.memo?.trim() || DEFAULT_GRANT_REASON);
  const { id } = await relay.createCampaign({ name: named(group.name, "coins email") });
  await relay.updateCampaign(id, { audienceKind: "segments", segmentIds: [listId], ...draft, text: htmlToText(draft.html) });
  await recordEmailAction(db, group.id, { fromAction: actionId, listPublicId: listId }, id, actorId);
  return { campaignId: id };
}
