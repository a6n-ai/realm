import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { createLeadSourceService } from "../lead-sources/service";
import { pageAt } from "../paging";
import type { CreateEnquiryInput, EnquiryListInput, EnquiryTab, Stage, UpdateEnquiryInput } from "./schemas";

export const ENQUIRY_PAGE = 25;
// Follow-ups fall at 10 AM India time on the chosen day.
const IST_OFFSET = 5.5 * 3_600_000;

export type EnquiryRow = {
  id: string;
  name: string;
  contact: string;
  occasion: string;
  source: string;
  stage: Stage;
  nextFollowUpAt: number | null;
  ownerId: string | null;
  ownerName: string | null;
  createdAt: number;
  lastActivityAt: number | null;
};
export type EnquiryActivityRow = { id: string; type: string; note: string | null; data: Record<string, string | number | null> | null; createdAt: number; actorName: string | null };
export type EnquiryDetail = EnquiryRow & { notes: string | null; activity: EnquiryActivityRow[] };
export type EnquiryResult = { ok: true; id: string } | { ok: false; code: "invalid" | "not_found" };

type Raw = Record<string, string | number | null>;
const CLOSED = sql`('won', 'lost')`;

function tabWhere(tab: EnquiryTab, now: number): SQL {
  switch (tab) {
    case "open":
      return sql`e.stage NOT IN ${CLOSED}`;
    case "due":
      return sql`e.stage NOT IN ${CLOSED} AND e.next_follow_up_at <= ${now}`;
    case "won":
      return sql`e.stage = 'won'`;
    case "lost":
      return sql`e.stage = 'lost'`;
    default:
      return sql`1 = 1`;
  }
}

export const followUpAt = (iso: string) => Date.parse(`${iso}T10:00:00Z`) - IST_OFFSET;

// Matches are on text the person typed, so LIKE wildcards in it are literal.
const needle = (q: string) => `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function createEnquiryService(db: CrmDb, org: string, now: () => number = Date.now) {
  const sources = createLeadSourceService(db, org, now);
  const activity = (enquiryId: string, createdBy: string | null, type: string, note: string | null, data: Record<string, string | number | null> | null = null) =>
    sql`INSERT INTO enquiry_activity (id, created_at, created_by, organization_id, enquiry_id, type, note, data)
      VALUES (${newId("eac")}, ${now()}, ${createdBy}, ${org}, ${enquiryId}, ${type}, ${note}, ${data ? JSON.stringify(data) : null})`;

  const select = sql`SELECT e.*, u.name AS owner_name,
      (SELECT max(created_at) FROM enquiry_activity a WHERE a.enquiry_id = e.id) AS last_activity_at
    FROM enquiries e LEFT JOIN users u ON u.id = e.owner_id`;

  const toRow = (r: Raw): EnquiryRow => ({
    id: r.id as string,
    name: r.name as string,
    contact: r.contact as string,
    occasion: r.occasion as string,
    source: r.source as string,
    stage: r.stage as Stage,
    nextFollowUpAt: r.next_follow_up_at as number | null,
    ownerId: r.owner_id as string | null,
    ownerName: r.owner_name as string | null,
    createdAt: r.created_at as number,
    lastActivityAt: r.last_activity_at as number | null,
  });

  const insert = (id: string, input: Pick<CreateEnquiryInput, "name" | "contact" | "occasion" | "notes">, source: string, by: string | null) =>
    sql`INSERT INTO enquiries (id, created_at, created_by, updated_at, updated_by, organization_id, name, contact, occasion, source, stage, notes)
      VALUES (${id}, ${now()}, ${by}, ${now()}, ${by}, ${org}, ${input.name}, ${input.contact}, ${input.occasion}, ${source}, 'new', ${input.notes ?? null})`;

  return {
    /** The public form: nobody is signed in, and the source is always the website. */
    async submit(input: Pick<CreateEnquiryInput, "name" | "contact" | "occasion">): Promise<{ id: string }> {
      const id = newId("enq");
      await atomic(db, () => [insert(id, input, "website", null), activity(id, null, "created", null, { source: "website" })]);
      return { id };
    },

    async list(input: EnquiryListInput): Promise<{ rows: EnquiryRow[]; page: number; pages: number }> {
      const like = input.q ? needle(input.q) : null;
      const order = input.tab === "due" ? sql`e.next_follow_up_at ASC` : sql`e.created_at DESC`;
      const where = sql`WHERE e.organization_id = ${org} AND ${tabWhere(input.tab, now())}
        ${input.source ? sql`AND e.source = ${input.source}` : sql``}
        ${like ? sql`AND (lower(e.name) LIKE ${like} ESCAPE '\\' OR lower(e.contact) LIKE ${like} ESCAPE '\\')` : sql``}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM enquiries e ${where}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, ENQUIRY_PAGE);
      const rows = await db.all<Raw>(sql`${select} ${where} ORDER BY ${order} LIMIT ${ENQUIRY_PAGE} OFFSET ${offset}`);
      return { rows: rows.map(toRow), page, pages };
    },

    async counts(): Promise<Record<EnquiryTab, number>> {
      const t = now();
      const [r] = await db.all<Record<EnquiryTab, number>>(sql`SELECT sum(${tabWhere("open", t)}) AS open, sum(${tabWhere("due", t)}) AS due,
          sum(${tabWhere("won", t)}) AS won, sum(${tabWhere("lost", t)}) AS lost, count(*) AS "all"
        FROM enquiries e WHERE e.organization_id = ${org}`);
      return { open: r?.open ?? 0, due: r?.due ?? 0, won: r?.won ?? 0, lost: r?.lost ?? 0, all: r?.all ?? 0 };
    },

    async get(id: string): Promise<EnquiryDetail | null> {
      const [r] = await db.all<Raw>(sql`${select} WHERE e.id = ${id} AND e.organization_id = ${org}`);
      if (!r) return null;
      const acts = await db.all<Raw>(sql`SELECT a.*, u.name AS actor_name FROM enquiry_activity a LEFT JOIN users u ON u.id = a.created_by
        WHERE a.enquiry_id = ${id} AND a.organization_id = ${org} ORDER BY a.created_at DESC, a.rowid DESC LIMIT 100`);
      return {
        ...toRow(r),
        notes: r.notes as string | null,
        activity: acts.map((a) => ({
          id: a.id as string,
          type: a.type as string,
          note: a.note as string | null,
          data: a.data ? (JSON.parse(a.data as string) as Record<string, string | number | null>) : null,
          createdAt: a.created_at as number,
          actorName: a.actor_name as string | null,
        })),
      };
    },

    /** Staff log an enquiry taken by phone or message. */
    async create(input: CreateEnquiryInput, actor: Actor): Promise<EnquiryResult> {
      const source = input.source ?? "other";
      if (!(await sources.accepts(source))) return { ok: false, code: "invalid" };
      const id = newId("enq");
      await atomic(db, () => [insert(id, input, source, actor.userId), activity(id, actor.userId, "created", null, { source })]);
      return { ok: true, id };
    },

    async update(input: UpdateEnquiryInput, actor: Actor): Promise<EnquiryResult> {
      const [had] = await db.all<{ source: string }>(sql`SELECT source FROM enquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!had) return { ok: false, code: "not_found" };
      if (!(await sources.accepts(input.source, had.source))) return { ok: false, code: "invalid" };
      await atomic(db, () => [
        sql`UPDATE enquiries SET name = ${input.name}, contact = ${input.contact}, occasion = ${input.occasion}, source = ${input.source ?? had.source},
            notes = ${input.notes ?? null}, updated_at = ${now()}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
      ]);
      return { ok: true, id: input.id };
    },

    async setStage(input: { id: string; stage: Stage; lostReason?: string; followUpOn?: string }, actor: Actor): Promise<EnquiryResult> {
      const [e] = await db.all<{ stage: string }>(sql`SELECT stage FROM enquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!e) return { ok: false, code: "not_found" };
      if (input.stage === "lost" && !input.lostReason) return { ok: false, code: "invalid" };
      const closed = input.stage === "won" || input.stage === "lost";
      const follow = !closed && input.followUpOn ? followUpAt(input.followUpOn) : null;
      await atomic(db, () => [
        sql`UPDATE enquiries SET stage = ${input.stage}, next_follow_up_at = ${follow}, updated_at = ${now()}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        activity(input.id, actor.userId, "stage", null, { from: e.stage, to: input.stage, reason: input.stage === "lost" ? input.lostReason! : null, followUp: follow ? (input.followUpOn ?? null) : null }),
      ]);
      return { ok: true, id: input.id };
    },

    async addNote(input: { id: string; type: string; note: string }, actor: Actor): Promise<EnquiryResult> {
      const [e] = await db.all<{ stage: string }>(sql`SELECT stage FROM enquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!e) return { ok: false, code: "not_found" };
      await atomic(db, () => [
        // Reaching out moves a new enquiry to contacted.
        ...(e.stage === "new" && input.type !== "note"
          ? [sql`UPDATE enquiries SET stage = 'contacted', updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${input.id}`]
          : []),
        activity(input.id, actor.userId, input.type, input.note),
      ]);
      return { ok: true, id: input.id };
    },

    /** Active members who can own an enquiry. */
    async staff(): Promise<{ id: string; name: string }[]> {
      return db.all<{ id: string; name: string }>(sql`SELECT u.id, u.name FROM members m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = ${org} AND u.status = 'active' ORDER BY u.name`);
    },

    /** The owner must work in this organisation; null clears it. */
    async assign(input: { id: string; ownerId: string | null }, actor: Actor): Promise<EnquiryResult> {
      const [e] = await db.all<{ id: string }>(sql`SELECT id FROM enquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!e) return { ok: false, code: "not_found" };
      if (input.ownerId) {
        const [m] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM members m JOIN users u ON u.id = m.user_id
          WHERE m.organization_id = ${org} AND m.user_id = ${input.ownerId} AND u.status = 'active'`);
        if (!m?.n) return { ok: false, code: "invalid" };
      }
      await atomic(db, () => [
        sql`UPDATE enquiries SET owner_id = ${input.ownerId}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${input.id}`,
        activity(input.id, actor.userId, "owner", null, { ownerId: input.ownerId }),
      ]);
      return { ok: true, id: input.id };
    },
  };
}
