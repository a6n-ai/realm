import { mapRows, normalizeAddress, parseCsv } from "@foundry/commons";
import {
  createContactListFromSegmentSchema,
  createContactListSchema,
  importMappingSchema,
  manualContactSchema,
  MAX_IMPORT_BYTES,
} from "@relay/engine";
import { desc, eq, inArray, sql, type AnyColumn } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks, commit, guard } from "@/lib/menu/batch.d1";
import type { CampaignRouteDeps } from "./campaign-routes.d1";

export {
  createContactListFromSegmentSchema,
  createContactListSchema,
  importMappingSchema,
  manualContactSchema,
  MAX_IMPORT_BYTES,
};

const inIds = (col: AnyColumn, ids: string[]) =>
  ids.length <= 90 ? inArray(col, ids) : sql`${col} in (select value from json_each(${JSON.stringify(ids)}))`;

export interface ContactListRow {
  publicId: string;
  name: string;
  consentSource: string;
  consentAt: number;
  consentNote: string | null;
  memberCount: number;
  createdAt: number;
  isSegment: boolean;
}

export async function listContactLists(db: Db): Promise<ContactListRow[]> {
  const rows = await db
    .select({
      publicId: s.contactList.id,
      name: s.contactList.name,
      consentSource: s.contactList.consentSource,
      consentAt: s.contactList.consentAt,
      consentNote: s.contactList.consentNote,
      memberCount: s.contactList.memberCount,
      createdAt: s.contactList.createdAt,
      segmentDef: s.contactList.segmentDef,
    })
    .from(s.contactList)
    .orderBy(desc(s.contactList.createdAt), sql`${s.contactList}.rowid desc`);
  return rows.map(({ segmentDef, ...r }) => ({ ...r, isSegment: segmentDef != null }));
}

interface CreateContactListInput {
  name: string;
  consentSource: z.infer<typeof createContactListSchema>["consentSource"];
  consentAt: number;
  consentNote?: string;
}

export async function createContactList(
  db: Db,
  input: CreateContactListInput,
): Promise<{ publicId: string }> {
  const [row] = await db
    .insert(s.contactList)
    .values(input)
    .returning({ publicId: s.contactList.id });
  return { publicId: row!.publicId };
}

async function insertMembersAndRecount(
  db: Db,
  listId: string,
  members: { email: string | null; phone: string | null; name: string | null; vars: Record<string, string> }[],
): Promise<number> {
  let imported = 0;
  if (members.length > 0) {
    const values = members.map((m) => ({ listId, ...m }));
    // D1 binds at most 100 params per statement; pack each insert under 90.
    const perRow = db.insert(s.contactListMember).values(values[0]!).toSQL().params.length;
    const batchRows = Math.max(1, Math.floor(90 / perRow));
    for (const slice of chunks(values, batchRows)) {
      const inserted = await db
        .insert(s.contactListMember)
        .values(slice)
        // Re-importing/resyncing the same set must not duplicate members.
        .onConflictDoNothing()
        .returning({ id: s.contactListMember.id });
      imported += inserted.length;
    }
  }
  await db
    .update(s.contactList)
    .set({
      memberCount: sql<number>`(select count(*) from ${s.contactListMember} where ${s.contactListMember.listId} = ${listId})`,
      updatedAt: Date.now(),
    })
    .where(eq(s.contactList.id, listId));
  return imported;
}

async function fetchSegmentMembers(
  db: Db,
  deps: CampaignRouteDeps,
  segment: z.infer<typeof createContactListFromSegmentSchema>["segment"],
) {
  const ids = [...new Set(await deps.resolveSegment(segment))];
  if (ids.length === 0) return [];

  const rows = await db
    .select({
      email: s.users.email,
      name: s.users.name,
      phone: s.users.phone,
    })
    .from(s.users)
    .where(inIds(s.users.id, ids));

  return rows.map((r) => ({
    email: r.email ?? null,
    phone: r.phone ?? null,
    name: r.name ?? null,
    vars: {},
  }));
}

/**
 * Snapshot a segment (min orders/spend/etc) into a static contact list, same
 * way a CSV import would. Loses live re-evaluation — someone who crosses the
 * threshold later is not added until resynced — that tradeoff is why the
 * segment filters also remain available directly on the campaign audience
 * builder. The segment is stored on the list so it can be resynced later.
 */
export async function createContactListFromSegment(
  db: Db,
  deps: CampaignRouteDeps,
  input: z.infer<typeof createContactListFromSegmentSchema>,
): Promise<{ publicId: string; imported: number }> {
  const { segment, ...listInput } = input;

  const [list] = await db
    .insert(s.contactList)
    .values({ ...listInput, segmentDef: segment })
    .returning({ id: s.contactList.id, publicId: s.contactList.id });

  const members = await fetchSegmentMembers(db, deps, segment);
  const imported = await insertMembersAndRecount(db, list!.id, members);
  return { publicId: list!.publicId, imported };
}

/**
 * Re-run a segment-sourced list's query and add anyone new. Never removes
 * existing members — someone who drops below the threshold stays on the
 * list rather than being silently unmailed of something they were told about.
 */
export async function resyncContactList(
  db: Db,
  deps: CampaignRouteDeps,
  listPublicId: string,
): Promise<{ imported: number } | { error: string; status: number }> {
  const [list] = await db
    .select({ id: s.contactList.id, segmentDef: s.contactList.segmentDef })
    .from(s.contactList)
    .where(eq(s.contactList.id, listPublicId))
    .limit(1);
  if (!list) return { error: "List not found", status: 404 };
  if (!list.segmentDef) return { error: "List was not built from a segment", status: 400 };

  const segment = list.segmentDef as z.infer<typeof createContactListFromSegmentSchema>["segment"];
  const members = await fetchSegmentMembers(db, deps, segment);
  const imported = await insertMembersAndRecount(db, list.id, members);
  return { imported };
}

export interface ContactListMemberRow {
  publicId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  unsubscribedAt: number | null;
}

export async function listContactListMembers(
  db: Db,
  listPublicId: string,
): Promise<ContactListMemberRow[] | null> {
  const [list] = await db
    .select({ id: s.contactList.id })
    .from(s.contactList)
    .where(eq(s.contactList.id, listPublicId))
    .limit(1);
  if (!list) return null;

  return db
    .select({
      publicId: s.contactListMember.id,
      name: s.contactListMember.name,
      email: s.contactListMember.email,
      phone: s.contactListMember.phone,
      unsubscribedAt: s.contactListMember.unsubscribedAt,
    })
    .from(s.contactListMember)
    .where(eq(s.contactListMember.listId, list.id))
    .orderBy(s.contactListMember.name);
}

export async function getContactListMember(
  db: Db,
  memberPublicId: string,
): Promise<ContactListMemberRow | null> {
  const [row] = await db
    .select({
      publicId: s.contactListMember.id,
      name: s.contactListMember.name,
      email: s.contactListMember.email,
      phone: s.contactListMember.phone,
      unsubscribedAt: s.contactListMember.unsubscribedAt,
    })
    .from(s.contactListMember)
    .where(eq(s.contactListMember.id, memberPublicId))
    .limit(1);
  return row ?? null;
}

export async function addContactListMembers(
  db: Db,
  listPublicId: string,
  contacts: z.infer<typeof manualContactSchema>[],
): Promise<{ imported: number } | { error: string; status: number }> {
  const [list] = await db
    .select({ id: s.contactList.id })
    .from(s.contactList)
    .where(eq(s.contactList.id, listPublicId))
    .limit(1);
  if (!list) return { error: "List not found", status: 404 };

  const imported = await insertMembersAndRecount(
    db,
    list.id,
    contacts.map((c) => ({
      email: c.email ? normalizeAddress(c.email) : null,
      phone: c.phone ? normalizeAddress(c.phone) : null,
      name: c.name,
      vars: {},
    })),
  );
  return { imported };
}

export async function importContactListMembers(
  db: Db,
  listPublicId: string,
  file: File,
  mapping: { email?: string; phone?: string; name: string },
): Promise<{ imported: number; rejected: { row: number; reason: string }[] } | { error: string; status: number }> {
  if (file.size > MAX_IMPORT_BYTES) return { error: "File is larger than 5MB", status: 413 };
  if (!mapping.name) return { error: "Map a name column", status: 400 };
  if (!mapping.email && !mapping.phone) return { error: "Map an email or phone column", status: 400 };

  const [list] = await db
    .select({ id: s.contactList.id })
    .from(s.contactList)
    .where(eq(s.contactList.id, listPublicId))
    .limit(1);
  if (!list) return { error: "List not found", status: 404 };

  const { valid, rejected } = mapRows(parseCsv(await file.text()), mapping);
  const imported = await insertMembersAndRecount(
    db,
    list.id,
    valid.map((c) => ({ email: c.email ?? null, phone: c.phone ?? null, name: c.name ?? null, vars: c.vars })),
  );

  return { imported, rejected };
}

/**
 * Delete a list — refused once any campaign (any status, past or present)
 * has named it in its audience, since deleting it out from under a sent
 * campaign would make that campaign's own record of who it mailed
 * unrecoverable. audience.listIds is JSON (no FK), so this checks via json_each.
 */
export async function deleteContactList(
  db: Db,
  listPublicId: string,
): Promise<{ ok: true } | { error: string; status: number }> {
  const [list] = await db
    .select({ id: s.contactList.id })
    .from(s.contactList)
    .where(eq(s.contactList.id, listPublicId))
    .limit(1);
  if (!list) return { error: "List not found", status: 404 };

  const [used] = await db
    .select({ id: s.campaign.id })
    .from(s.campaign)
    .where(
      sql`exists (select 1 from json_each(case when json_type(${s.campaign.audience}, '$.listIds') = 'array' then json_extract(${s.campaign.audience}, '$.listIds') else '[]' end) where value = ${listPublicId})`,
    )
    .limit(1);
  if (used) return { error: "This list has been used in a campaign and can't be deleted", status: 409 };

  const InUse = class extends Error {};
  try {
    await commit(
      db,
      [
        guard(
          "not exists (select 1 from campaign where exists (select 1 from json_each(case when json_type(audience, '$.listIds') = 'array' then json_extract(audience, '$.listIds') else '[]' end) where value = ?))",
          [listPublicId],
        ),
        db.delete(s.contactListMember).where(eq(s.contactListMember.listId, list.id)),
        db.delete(s.contactList).where(eq(s.contactList.id, list.id)),
      ],
      () => new InUse(),
    );
  } catch (e) {
    if (e instanceof InUse) {
      return { error: "This list has been used in a campaign and can't be deleted", status: 409 };
    }
    throw e;
  }
  return { ok: true };
}
