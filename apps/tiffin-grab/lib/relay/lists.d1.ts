import { mapRows, parseCsv } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import type {
  createContactListFromSegmentSchema,
  createContactListSchema,
  importMappingSchema,
  manualContactSchema,
} from "@relay/engine";
import type { SegmentSummary } from "@relay/sdk";
import { eq, isNotNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CampaignRouteDeps } from "@/lib/notifications/engine/campaign-routes.d1";
import { listFailure } from "./campaign-errors";
import type { RelayClient, RelayMember } from "./client";
import { importPeople, memberName, toMember, type Person } from "./list-members.pure";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export type ContactListRow = {
  publicId: string;
  name: string;
  consentSource: string;
  consentAt: number;
  consentNote: string | null;
  memberCount: number;
  createdAt: number;
  isSegment: boolean;
};
export type ContactListMemberRow = {
  publicId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
};
export type Failure = { error: string; status: number };
const log = createLogger("relay-lists");
type Segment = z.infer<typeof createContactListFromSegmentSchema>["segment"];

/** Relay answers a refusal as a thrown error; the routes answer `{ error, status }`. */
export async function refusable<T>(work: () => Promise<T>): Promise<T | Failure> {
  try {
    return await work();
  } catch (err) {
    const failure = listFailure(err);
    if (failure.status >= 500) log.error({ err }, "contact list call failed");
    return failure;
  }
}

const detailsOf = async (db: Db, listId: string) => (await db.select().from(s.relayLists).where(eq(s.relayLists.listId, listId)))[0];

const toRow = (l: SegmentSummary, d?: { consentAt: number; segmentDef: unknown }): ContactListRow => ({
  publicId: l.id,
  name: l.name,
  consentSource: l.consentSource,
  consentAt: d?.consentAt ?? l.createdAt,
  consentNote: l.consentNote,
  memberCount: l.members,
  createdAt: l.createdAt,
  isSegment: d?.segmentDef != null,
});

/** Every list but those a customer group rewrites: an edit to one of those would be lost at the next sync. */
export async function listContactLists(db: Db, relay: RelayClient): Promise<ContactListRow[]> {
  const [lists, details, groupLists] = await Promise.all([
    relay.listSegments(),
    db.select({ listId: s.relayLists.listId, consentAt: s.relayLists.consentAt, segmentDef: s.relayLists.segmentDef }).from(s.relayLists),
    db.select({ listId: s.relayLists.listId }).from(s.relayLists).where(isNotNull(s.relayLists.groupId)),
  ]);
  const byId = new Map(details.map((d) => [d.listId, d]));
  const hidden = new Set(groupLists.map((g) => g.listId));
  return lists.filter((l) => !hidden.has(l.id)).map((l) => toRow(l, byId.get(l.id)));
}

const toMemberRow = (m: RelayMember): ContactListMemberRow => ({
  publicId: m.id,
  name: memberName(m),
  email: m.email,
  phone: m.phone,
});

export async function getContactList(
  db: Db,
  relay: RelayClient,
  listId: string,
  page: { after?: string; q?: string } = {},
): Promise<{ list: ContactListRow; members: ContactListMemberRow[]; nextCursor: string | null } | null> {
  try {
    const [list, details, members] = await Promise.all([
      relay.getSegment(listId),
      detailsOf(db, listId),
      relay.listMembers(listId, page.after || undefined, page.q?.trim() || undefined),
    ]);
    return { list: toRow(list, details), members: members.rows.map(toMemberRow), nextCursor: members.nextCursor };
  } catch (e) {
    if (e instanceof Error && e.message === "not found") return null;
    throw e;
  }
}

/** Relay has no lookup by member id, so the caller names the email or phone it shows; the id still decides who it is. */
export async function getContactListMember(relay: RelayClient, listId: string, memberId: string, contact: string): Promise<ContactListMemberRow | null> {
  const { rows } = await relay.listMembers(listId, undefined, contact);
  const found = rows.find((m) => m.id === memberId);
  return found ? toMemberRow(found) : null;
}

type NewList = z.infer<typeof createContactListSchema>;

async function makeList(db: Db, relay: RelayClient, input: NewList, segmentDef: Segment | null): Promise<string> {
  const { id } = await relay.createSegment({ name: input.name, consentSource: input.consentSource, consentNote: input.consentNote || undefined });
  try {
    await db.insert(s.relayLists).values({ listId: id, consentAt: input.consentAt, segmentDef } as never);
  } catch (e) {
    // Without its consent date the list would count from today, which could mail people whose yes has run out.
    await relay.deleteSegment(id).catch(() => undefined);
    throw e;
  }
  return id;
}

export const createContactList = (db: Db, relay: RelayClient, input: NewList): Promise<{ publicId: string } | Failure> =>
  refusable(async () => ({ publicId: await makeList(db, relay, input, null) }));

const consentAtOf = async (db: Db, list: SegmentSummary) => (await detailsOf(db, list.id))?.consentAt ?? list.createdAt;

async function segmentPeople(db: Db, deps: CampaignRouteDeps, segment: Segment): Promise<Person[]> {
  const ids = [...new Set(await deps.resolveSegment(segment))];
  if (ids.length === 0) return [];
  return db
    .select({ email: s.users.email, name: s.users.name, phone: s.users.phone })
    .from(s.users)
    .where(sql`${s.users.id} in (select value from json_each(${JSON.stringify(ids)}))`);
}

const members = (people: Person[], consentAt: number) => people.flatMap((p) => toMember(p, consentAt) ?? []);

/** A snapshot of the customers a filter matches now. The filter is kept, so Resync can add those who match later. */
export const createContactListFromSegment = (
  db: Db,
  relay: RelayClient,
  deps: CampaignRouteDeps,
  { segment, ...input }: z.infer<typeof createContactListFromSegmentSchema>,
): Promise<{ publicId: string; imported: number } | Failure> =>
  refusable(async () => {
    const people = await segmentPeople(db, deps, segment);
    const publicId = await makeList(db, relay, input, segment);
    const { added } = await importPeople(relay, publicId, members(people, input.consentAt));
    return { publicId, imported: added };
  });

/** Adds new matches only: nobody leaves a list they were told about because they fell below the filter. */
export const resyncContactList = (db: Db, relay: RelayClient, deps: CampaignRouteDeps, listId: string): Promise<{ imported: number } | Failure> =>
  refusable(async () => {
    const details = await detailsOf(db, listId);
    if (!details?.segmentDef) return { error: "List was not built from a segment", status: 400 };
    const people = await segmentPeople(db, deps, details.segmentDef as Segment);
    const { added } = await importPeople(relay, listId, members(people, details.consentAt));
    return { imported: added };
  });

export const addContactListMembers = (
  db: Db,
  relay: RelayClient,
  listId: string,
  contacts: z.infer<typeof manualContactSchema>[],
): Promise<{ imported: number } | Failure> =>
  refusable(async () => {
    const list = await relay.getSegment(listId);
    const consentAt = await consentAtOf(db, list);
    const rows = contacts.map((c) => toMember(c, consentAt));
    const bad = rows.indexOf(null);
    if (bad >= 0) return { error: `Check the email or phone for ${contacts[bad]!.name}. A phone outside Canada and the US needs its country code.`, status: 400 };
    const { added, suppressed, conflicts } = await importPeople(relay, listId, rows.flatMap((r) => r ?? []));
    if (added === 0 && suppressed > 0) return { error: "Not added: this address unsubscribed, bounced or complained.", status: 409 };
    if (added === 0 && conflicts > 0) return { error: "Not added: this phone belongs to another contact.", status: 409 };
    return { imported: added };
  });

export const importContactListMembers = (
  db: Db,
  relay: RelayClient,
  listId: string,
  file: File,
  mapping: z.infer<typeof importMappingSchema>,
): Promise<{ imported: number; suppressed: number; rejected: { row: number; reason: string }[] } | Failure> =>
  refusable(async () => {
    if (file.size > MAX_IMPORT_BYTES) return { error: "File is larger than 5MB", status: 413 };
    if (!mapping.name) return { error: "Map a name column", status: 400 };
    if (!mapping.email && !mapping.phone) return { error: "Map an email or phone column", status: 400 };
    const list = await relay.getSegment(listId);
    const consentAt = await consentAtOf(db, list);

    const parsed = parseCsv(await file.text());
    const { valid, rejected } = mapRows(parsed, mapping);
    // Rows come back in file order, so the row numbers not rejected belong to the valid ones.
    const refused = new Set(rejected.map((r) => r.row));
    const rowNumbers = parsed.rows.map((_, i) => i + 1).filter((n) => !refused.has(n));
    const rows = valid.map((c) => toMember(c, consentAt));
    const unusable = rows.flatMap((r, i) => (r ? [] : [{ row: rowNumbers[i]!, reason: "invalid email or phone" }]));

    const { added, suppressed } = await importPeople(relay, listId, rows.flatMap((r) => r ?? []));
    return {
      imported: added,
      suppressed,
      rejected: [...rejected.map(({ row, reason }) => ({ row, reason })), ...unusable].sort((a, b) => a.row - b.row),
    };
  });

export const deleteContactList = (db: Db, relay: RelayClient, listId: string): Promise<{ ok: true } | Failure> =>
  refusable(async () => {
    const details = await detailsOf(db, listId);
    if (details?.groupId) return { error: "This list belongs to a customer group and can't be deleted here", status: 409 };
    await relay.deleteSegment(listId);
    await db.delete(s.relayLists).where(eq(s.relayLists.listId, listId));
    return { ok: true as const };
  });
