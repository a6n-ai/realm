import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { isStaffEmail } from "../auth/membership";
import { createLeadSourceService } from "../lead-sources/service";
import { createOwnerService } from "../owners/service";
import { normalizePhone, phoneNeedle } from "../customers/phone";
import { pageAt } from "../paging";
import type { CreateInquiryInput, InquiryListInput, InquiryTab, Stage, UpdateInquiryInput } from "./schemas";

export const INQUIRY_PAGE = 25;
const DUBAI_OFFSET = 4 * 3_600_000;

export type InquiryRow = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  source: string | null;
  stage: Stage;
  nextFollowUpAt: number | null;
  planInterest: string | null;
  planName: string | null;
  ownerName: string | null;
  customerId: string | null;
  orderId: string | null;
  createdAt: number;
  lastActivityAt: number | null;
};
export type InquiryActivityRow = { id: string; type: string; note: string | null; data: Record<string, string | number | null> | null; createdAt: number; actorName: string | null };
export type InquiryDetail = InquiryRow & { tierInterest: string | null; tierInterestName: string | null; daysInterest: number | null; preferredStart: string | null; lostReason: string | null; notes: string | null; activity: InquiryActivityRow[] };
export type InquiryResult = { ok: true; id: string; reinquiry?: boolean } | { ok: false; code: "invalid" | "not_found" | "duplicate" | "already_converted" | "staff_email" };

type Raw = Record<string, string | number | null>;
const CLOSED = sql`('converted', 'lost')`;

function tabWhere(tab: InquiryTab, now: number): SQL {
  switch (tab) {
    case "open":
      return sql`i.stage NOT IN ${CLOSED}`;
    case "due":
      return sql`i.stage NOT IN ${CLOSED} AND i.next_follow_up_at <= ${now}`;
    case "converted":
      return sql`i.stage = 'converted'`;
    case "lost":
      return sql`i.stage = 'lost'`;
    default:
      return sql`1 = 1`;
  }
}

/** A follow-up date means 10 AM in Dubai that day. */
export const followUpAt = (iso: string) => Date.parse(`${iso}T10:00:00Z`) - DUBAI_OFFSET;

const isUnique = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e));

export function createInquiryService(db: CrmDb, org: string, now: () => number = Date.now) {
  const sources = createLeadSourceService(db, org, now);
  const owners = createOwnerService(db, org, now);
  const activity = (inquiryId: string, actor: Actor, type: string, note: string | null, data: Record<string, string | number | null> | null = null) =>
    sql`INSERT INTO inquiry_activity (id, created_at, created_by, organization_id, inquiry_id, type, note, data)
      VALUES (${newId("iac")}, ${now()}, ${actor.userId}, ${org}, ${inquiryId}, ${type}, ${note}, ${data ? JSON.stringify(data) : null})`;

  const select = sql`SELECT i.*, p.name AS plan_name, u.name AS owner_name, z.name AS tier_name,
      (SELECT max(created_at) FROM inquiry_activity a WHERE a.inquiry_id = i.id) AS last_activity_at
    FROM inquiries i
    LEFT JOIN plans p ON p.organization_id = i.organization_id AND p.key = i.plan_interest
    LEFT JOIN portion_sizes z ON z.organization_id = i.organization_id AND z.key = i.tier_interest
    LEFT JOIN users u ON u.id = i.owner_id`;

  const toRow = (r: Raw): InquiryRow => ({
    id: r.id as string,
    name: r.name as string | null,
    phone: r.phone as string | null,
    email: r.email as string | null,
    source: r.source as string | null,
    stage: r.stage as Stage,
    nextFollowUpAt: r.next_follow_up_at as number | null,
    planInterest: r.plan_interest as string | null,
    planName: r.plan_name as string | null,
    ownerName: r.owner_name as string | null,
    customerId: r.customer_id as string | null,
    orderId: r.order_id as string | null,
    createdAt: r.created_at as number,
    lastActivityAt: r.last_activity_at as number | null,
  });

  // Any listed size, switched on or not: a lead keeps what was asked for.
  const knownSize = async (key?: string) =>
    !key || (await db.all(sql`SELECT 1 FROM portion_sizes WHERE organization_id = ${org} AND key = ${key}`)).length > 0;

  // The same person by phone or email, at any stage.
  const match = async (phone?: string, email?: string) => {
    if (!phone && !email) return null;
    const [m] = await db.all<{ id: string }>(sql`SELECT id FROM inquiries WHERE organization_id = ${org}
      AND (${phone ? sql`phone = ${phone}` : sql`0`} OR ${email ? sql`email = ${email}` : sql`0`}) LIMIT 1`);
    return m?.id ?? null;
  };

  return {
    async list(input: InquiryListInput): Promise<{ rows: InquiryRow[]; page: number; pages: number }> {
      const like = input.q ? `%${phoneNeedle(input.q.toLowerCase())}%` : null;
      // Due first by follow-up date; everything else newest first.
      const order = input.tab === "due" ? sql`i.next_follow_up_at ASC` : sql`i.created_at DESC`;
      const where = sql`WHERE i.organization_id = ${org} AND ${tabWhere(input.tab, now())}
        ${input.source ? sql`AND i.source = ${input.source}` : sql``}
        ${like ? sql`AND (lower(coalesce(i.name, '')) LIKE ${like} OR i.phone LIKE ${like} OR i.email LIKE ${like})` : sql``}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM inquiries i ${where}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, INQUIRY_PAGE);
      const rows = await db.all<Raw>(sql`${select} ${where} ORDER BY ${order} LIMIT ${INQUIRY_PAGE} OFFSET ${offset}`);
      return { rows: rows.map(toRow), page, pages };
    },

    async counts(): Promise<Record<InquiryTab, number>> {
      const t = now();
      const [r] = await db.all<Record<InquiryTab, number>>(sql`SELECT sum(${tabWhere("open", t)}) AS open, sum(${tabWhere("due", t)}) AS due,
          sum(${tabWhere("converted", t)}) AS converted, sum(${tabWhere("lost", t)}) AS lost, count(*) AS "all"
        FROM inquiries i WHERE i.organization_id = ${org}`);
      return { open: r?.open ?? 0, due: r?.due ?? 0, converted: r?.converted ?? 0, lost: r?.lost ?? 0, all: r?.all ?? 0 };
    },

    async get(id: string): Promise<InquiryDetail | null> {
      const [r] = await db.all<Raw>(sql`${select} WHERE i.id = ${id} AND i.organization_id = ${org}`);
      if (!r) return null;
      const acts = await db.all<Raw>(sql`SELECT a.*, u.name AS actor_name FROM inquiry_activity a LEFT JOIN users u ON u.id = a.created_by
        WHERE a.inquiry_id = ${id} AND a.organization_id = ${org} ORDER BY a.created_at DESC, a.rowid DESC LIMIT 100`);
      return {
        ...toRow(r),
        tierInterest: r.tier_interest as string | null,
        tierInterestName: r.tier_name as string | null,
        daysInterest: r.days_interest as number | null,
        preferredStart: r.preferred_start as string | null,
        lostReason: r.lost_reason as string | null,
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

    /** New lead, or a repeat contact logged on the lead already open for that phone or email. */
    async create(input: CreateInquiryInput, actor: Actor): Promise<InquiryResult> {
      const phone = input.phone ? normalizePhone(input.phone) : undefined;
      if (phone === null || !(await sources.accepts(input.source)) || !(await knownSize(input.tierInterest))) return { ok: false, code: "invalid" };
      const existing = await match(phone, input.email);
      if (existing) {
        await atomic(db, () => [
          // A lost or converted lead that calls again is a live lead again.
          sql`UPDATE inquiries SET stage = CASE WHEN stage IN ${CLOSED} THEN 'new' ELSE stage END, updated_at = ${now()}, updated_by = ${actor.userId}
            WHERE id = ${existing}`,
          activity(existing, actor, "reinquiry", input.notes ?? null, { source: input.source ?? null }),
        ]);
        return { ok: true, id: existing, reinquiry: true };
      }
      const id = newId("inq");
      const at = now();
      const ownerId = await owners.assign("inquiry", actor, input.source);
      try {
        await atomic(db, () => [
          sql`INSERT INTO inquiries (id, created_at, created_by, updated_at, updated_by, organization_id, name, phone, email, source, stage, owner_id,
              plan_interest, tier_interest, days_interest, preferred_start, notes)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.name ?? null}, ${phone ?? null}, ${input.email ?? null},
              ${input.source ?? null}, 'new', ${ownerId}, ${input.planInterest ?? null}, ${input.tierInterest ?? null}, ${input.daysInterest ?? null},
              ${input.preferredStart ?? null}, ${input.notes ?? null})`,
          activity(id, actor, "created", null, { source: input.source ?? null }),
        ]);
      } catch (e) {
        if (isUnique(e)) return { ok: false, code: "duplicate" };
        throw e;
      }
      return { ok: true, id };
    },

    async update(input: UpdateInquiryInput, actor: Actor): Promise<InquiryResult> {
      const phone = input.phone ? normalizePhone(input.phone) : undefined;
      if (phone === null) return { ok: false, code: "invalid" };
      const [had] = await db.all<{ source: string | null }>(sql`SELECT source FROM inquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!(await sources.accepts(input.source, had?.source)) || !(await knownSize(input.tierInterest))) return { ok: false, code: "invalid" };
      try {
        const [res] = await atomic(db, () => [
          sql`UPDATE inquiries SET name = ${input.name ?? null}, phone = ${phone ?? null}, email = ${input.email ?? null}, source = ${input.source ?? null},
              plan_interest = ${input.planInterest ?? null}, tier_interest = ${input.tierInterest ?? null}, days_interest = ${input.daysInterest ?? null},
              preferred_start = ${input.preferredStart ?? null}, notes = ${input.notes ?? null}, updated_at = ${now()}, updated_by = ${actor.userId}
            WHERE id = ${input.id} AND organization_id = ${org}`,
        ]);
        return (res as { meta?: { changes?: number } })?.meta?.changes === 1 ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
      } catch (e) {
        if (isUnique(e)) return { ok: false, code: "duplicate" };
        throw e;
      }
    },

    /** Move along the pipeline. Converted is reached only by creating the order. */
    async setStage(input: { id: string; stage: Exclude<Stage, "converted">; lostReason?: string; followUpOn?: string }, actor: Actor): Promise<InquiryResult> {
      const [i] = await db.all<{ stage: string }>(sql`SELECT stage FROM inquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!i) return { ok: false, code: "not_found" };
      if (input.stage === "lost" && !input.lostReason) return { ok: false, code: "invalid" };
      const follow = input.followUpOn ? followUpAt(input.followUpOn) : null;
      await atomic(db, () => [
        sql`UPDATE inquiries SET stage = ${input.stage}, lost_reason = ${input.stage === "lost" ? input.lostReason! : null},
            next_follow_up_at = ${input.stage === "lost" ? null : follow}, updated_at = ${now()}, updated_by = ${actor.userId}
          WHERE id = ${input.id}`,
        activity(input.id, actor, "stage_change", null, { from: i.stage, to: input.stage, reason: input.lostReason ?? null, followUp: input.followUpOn ?? null }),
      ]);
      return { ok: true, id: input.id };
    },

    async addNote(input: { id: string; type: string; note: string }, actor: Actor): Promise<InquiryResult> {
      const [i] = await db.all<{ stage: string }>(sql`SELECT stage FROM inquiries WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!i) return { ok: false, code: "not_found" };
      await atomic(db, () => [
        // Reaching out moves a new lead to contacted.
        ...(i.stage === "new" && input.type !== "note"
          ? [sql`UPDATE inquiries SET stage = 'contacted', updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${input.id}`]
          : []),
        activity(input.id, actor, input.type, input.note),
      ]);
      return { ok: true, id: input.id };
    },

    /**
     * First half of Convert: the customer for this lead. An existing customer with the same
     * phone or email is reused; otherwise one is created from the lead. The order comes next.
     */
    async customerFor(id: string, actor: Actor): Promise<InquiryResult> {
      const [i] = await db.all<Raw>(sql`SELECT * FROM inquiries WHERE id = ${id} AND organization_id = ${org}`);
      if (!i) return { ok: false, code: "not_found" };
      if (i.customer_id) return { ok: true, id: i.customer_id as string };
      const [found] = await db.all<{ id: string }>(sql`SELECT id FROM customers WHERE organization_id = ${org}
        AND (${i.phone ? sql`phone = ${i.phone}` : sql`0`} OR ${i.email ? sql`email = ${i.email}` : sql`0`}) LIMIT 1`);
      if (!found && i.email && (await isStaffEmail(db, i.email as string))) return { ok: false, code: "staff_email" };
      const customerId = found?.id ?? newId("cus");
      const at = now();
      await atomic(db, () => [
        ...(found
          ? []
          : [
              sql`INSERT INTO customers (id, created_at, created_by, updated_at, updated_by, organization_id, name, email, phone, source, notes)
                VALUES (${customerId}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${(i.name as string | null) ?? (i.phone as string)},
                  ${i.email}, ${i.phone}, ${i.source}, ${i.notes})`,
            ]),
        sql`UPDATE inquiries SET customer_id = ${customerId}, updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${id}`,
        activity(id, actor, found ? "customer_linked" : "customer_created", null, { customerId }),
      ]);
      return { ok: true, id: customerId };
    },
  };
}
