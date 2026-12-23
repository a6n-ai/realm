// D1 sibling of inquiries.service.ts. Each multi-write path (create or fold a contact, edit contact, status, follow-up, reassign) is ONE
// guarded batch: the row's updated_at is checked in the batch itself, so a concurrent writer trips the guard and nothing is written.
// The PG service's four transactions only queued in-app notices to the owner; in-app notices are Relay's on D1, so they are dropped.
// The customer email on convert goes through noticeStatementsD1 in its own batch (idempotent on its dedupeKey).
//
// Authorization is required, never an injected callback: every function that reads or writes by id takes `actor`/`visible` and fails closed
// (an inquiry of an organization the caller cannot see reads as not found). The PG list readers took no scope and relied on the caller's
// condition; these take `visible` and AND it into every query.
import { NotFoundError, ValidationError } from "@foundry/commons";
import type { Condition, FilterCondition } from "@foundry/commons/model/condition";
import type { PageRequest } from "@foundry/commons/util/pagination";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { normalizeMetaLeadId } from "@foundry/meta-pixel";
import { conditionToSql, columnResolver, makePublicId } from "@foundry/database";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { and, asc, desc, eq, getTableColumns, inArray, isNull, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Country as CountryCode } from "react-phone-number-input";
import type { SortState } from "@foundry/design-system/list-sort";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { ConflictError } from "@/lib/errors";
import { assertFiniteFollowUp, type LostReason } from "@/lib/inquiries/lost-reason";
import { generatedLeadName, isQuickAdd, looksGeneratedName } from "@/lib/inquiries/quick-add";
import { REINQUIRY_RECENT_DAYS, heatOf } from "@/lib/inquiries/reinquiry-heat";
import { SUB_STATUSES, SUB_STATUS_META, assertTransition, groupFor, isClosed, stageFor, type SubStatus } from "@/lib/inquiries/status";
import { commit, guard, type AuditHook, type Stmt } from "@/lib/menu/batch.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { orderBrand, orderTemplateVars } from "@/lib/notifications/events";
import { LIVE } from "@/lib/orders/status";
import { parseEmail, parsePhone } from "@/lib/services/contact";
import { assignableOwnerD1, defaultOrgIdD1, inquiryOwnerD1 } from "@/lib/staff/default-owner.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type InquiryRow = typeof s.inquiries.$inferSelect;
export type InquiryStage = InquiryRow["stage"];
export type ActivityType = "call" | "whatsapp" | "email" | "note" | "quote_sent" | "sample_sent" | "payment_link_sent" | "visit" | "callback";
export type FoldOutcome = "created" | "folded" | "reopened";
export type { LostReason };

/** The signed-in staff member and the organizations they may see: there is no way to act on a row without them. */
export type InquiryActor = { id: string | null; visible: Visible };


export type InquiryEffects = {
  now?: number;
  /** The app's default phone country (a setting, so the caller reads it). */
  country: CountryCode;
  /** Zone for a postal code (needs the catalog and the geocoder); null = unserved. */
  zoneFor(postalCode: string): Promise<string | null>;
  /** The owner of last resort when there is no staff at all. */
  systemUserId(): Promise<string | null>;
  /** The random draw for the percentage owner strategy. */
  roll?: number;
  /** Meta CRM events: fire-and-forget after the write, never part of it. */
  meta?: {
    created?(i: { publicId: string; metaLeadId: string | null; email: string | null; phone: string | null; fullName: string | null }): void;
    status?(i: { publicId: string; metaLeadId: string | null; email: string | null; phone: string | null; fullName: string | null }, to: SubStatus | null): void;
    qualified?(i: { publicId: string; metaLeadId: string | null; email: string; phone: string; fullName: string }): void;
  };
  audit?: AuditHook;
};

const newInquiryId = makePublicId("inq");
const newActivityId = makePublicId("iac");
const newLeadCounterId = makePublicId("lea");
const changed = () => new ConflictError("This inquiry just changed. Reload it and try again.");
const nowOf = (fx: { now?: number }) => fx.now ?? Date.now();
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const isEmpty = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
const sees = (visible: Visible, organizationId: string | null) => visible === "all" || (organizationId != null && visible.includes(organizationId));

/**
 * One row per person across the whole table, so a contact may match a row in a client the actor cannot see. Such a row is never named, read or
 * changed: the actor gets the same generic refusal whatever the row is, which also keeps it from probing other clients' contacts.
 */
const hiddenContact = () => new ValidationError("This contact can't be used");
const contactTaken = (actor: InquiryActor, other: { id: string; organizationId: string | null }, message: (id: string) => string) =>
  sees(actor.visible, other.organizationId) ? new ValidationError(message(other.id)) : hiddenContact();

/** Fields a create form may set beyond the contact: anything else a client sends (owner, customer, order, renewal state...) is dropped. */
const CREATE_FIELDS = ["planInterest", "mealSizeInterest", "personsInterest", "frequencyKeyInterest", "eatingDaysInterest", "postalCode", "preferredStart", "quotedPrice", "notes"] as const;
export const FILLABLE_FIELDS = [
  "fullName", "phone", "whatsappPhone", "email", "postalCode", "zoneId",
  "planInterest", "mealSizeInterest", "frequencyKeyInterest", "personsInterest", "eatingDaysInterest", "preferredStart",
] as const;
type Fillable = (typeof FILLABLE_FIELDS)[number];
const IDENTIFIERS = ["phone", "whatsappPhone", "email"] as const;

const STAGE_RANK: Record<InquiryStage, number> = { follow_up: 5, contacted: 4, quoted: 4, new: 3, converted: 2, lost: 1 };

/** A unique contact index lost a race. The D1 message names the index (expression indexes) or the columns. */
export const isContactConflict = (e: unknown): boolean => {
  const text = `${(e as Error)?.message ?? e} ${(e as { cause?: { message?: string } })?.cause?.message ?? ""}`;
  return /UNIQUE constraint failed/i.test(text) && /inquiries_(phone|email|whatsapp)_unique|inquiries\.(phone|email|whatsapp_phone)/i.test(text);
};

// ---- reads shared by the writers ----

export async function assertInquiriesVisible(db: Db, ids: readonly string[], visible: Visible): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  if (noVisibleOrgs(visible)) throw new NotFoundError("Inquiry not found");
  let found = 0;
  for (let i = 0; i < unique.length; i += 90) {
    const part = unique.slice(i, i + 90);
    found += (await db.select({ id: s.inquiries.id }).from(s.inquiries).where(and(inArray(s.inquiries.id, part), orgScope(s.inquiries.organizationId, visible)))).length;
  }
  if (found !== unique.length) throw new NotFoundError("Inquiry not found");
}

/** One inquiry, for a caller who may see it; a hidden one reads as not found so ids of another client are not confirmed to exist. */
export async function readInquiry(db: Db, actor: Pick<InquiryActor, "visible">, id: string): Promise<InquiryRow> {
  const [row] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, id)).limit(1);
  if (!row || !sees(actor.visible, row.organizationId)) throw new NotFoundError("Inquiry not found");
  return row;
}

function contactPredicate(phone: string | null, email?: string | null, whatsappPhone?: string | null): SQL | null {
  // A number matches either stored number: people often enquire from WhatsApp on a different phone.
  const numbers = [...new Set([phone, whatsappPhone].filter((n): n is string => !!n).map((n) => n.toLowerCase()))];
  const parts = [
    ...numbers.flatMap((n) => [eq(sql`lower(${s.inquiries.phone})`, n), eq(sql`lower(${s.inquiries.whatsappPhone})`, n)]),
    email ? eq(sql`lower(${s.inquiries.email})`, email.toLowerCase()) : undefined,
  ].filter((p): p is SQL => !!p);
  return parts.length ? or(...parts)! : null;
}

/** One open inquiry per person: a phone OR email match on an open (not converted/lost) inquiry is the same person. Email wins; newest first. */
export async function findOpenMatch(db: Db, phone: string | null, email?: string | null, excludeId?: string, whatsappPhone?: string | null): Promise<InquiryRow | null> {
  const match = contactPredicate(phone, email, whatsappPhone);
  if (!match) return null;
  const rows = await db.select().from(s.inquiries)
    .where(and(match, notInArray(s.inquiries.stage, ["converted", "lost"]), excludeId != null ? ne(s.inquiries.id, excludeId) : undefined))
    .orderBy(desc(s.inquiries.createdAt), desc(s.inquiries.id));
  return (email ? rows.find((r) => r.email?.toLowerCase() === email.toLowerCase()) : undefined) ?? rows[0] ?? null;
}

/** Any-stage match: the person's row (stage rank, then email, then latest activity), plus a second row that matched another identifier. */
export async function findMatch(db: Db, phone: string | null, email?: string | null, excludeId?: string, whatsappPhone?: string | null): Promise<{ match: InquiryRow | null; conflictWith: InquiryRow | null }> {
  const match = contactPredicate(phone, email, whatsappPhone);
  if (!match) return { match: null, conflictWith: null };
  const rows = await db.select({ row: s.inquiries, latest: sql<number>`coalesce((select max(${s.inquiryActivities.createdAt}) from ${s.inquiryActivities} where ${s.inquiryActivities.inquiryId} = ${s.inquiries.id}), 0)` })
    .from(s.inquiries).where(and(match, excludeId != null ? ne(s.inquiries.id, excludeId) : undefined));
  if (!rows.length) return { match: null, conflictWith: null };
  const byEmail = (r: InquiryRow) => (email && r.email?.toLowerCase() === email.toLowerCase() ? 1 : 0);
  rows.sort((a, b) => STAGE_RANK[b.row.stage] - STAGE_RANK[a.row.stage] || byEmail(b.row) - byEmail(a.row) || Number(b.latest) - Number(a.latest) || b.row.createdAt - a.row.createdAt || a.row.id.localeCompare(b.row.id));
  const [first, ...rest] = rows.map((r) => r.row);
  return { match: first!, conflictWith: rest[0] ?? null };
}

/** Values from a repeat contact that the row lacks. Identifiers another row already holds are skipped (they would break the unique indexes). */
export async function fillEmpty(db: Db, row: InquiryRow, incoming: Partial<InquiryRow>): Promise<{ patch: Partial<InquiryRow>; skipped: (typeof IDENTIFIERS)[number][] }> {
  const patch: Partial<Record<Fillable, unknown>> = {};
  for (const f of FILLABLE_FIELDS) {
    const next = incoming[f];
    if (isEmpty(next)) continue;
    const current = row[f];
    const replaceable = f === "fullName" ? row.leadNumber != null && typeof current === "string" && looksGeneratedName(current) : isEmpty(current);
    if (replaceable) patch[f] = next;
  }
  const skipped: (typeof IDENTIFIERS)[number][] = [];
  for (const f of IDENTIFIERS) {
    const v = patch[f];
    if (typeof v !== "string") continue;
    const lower = v.toLowerCase();
    const held = f === "email" ? eq(sql`lower(${s.inquiries.email})`, lower) : or(eq(sql`lower(${s.inquiries.phone})`, lower), eq(sql`lower(${s.inquiries.whatsappPhone})`, lower));
    const [other] = await db.select({ id: s.inquiries.id }).from(s.inquiries).where(and(held, ne(s.inquiries.id, row.id))).limit(1);
    if (other) { delete patch[f]; skipped.push(f); }
  }
  return { patch: patch as Partial<InquiryRow>, skipped };
}

async function resolveSource(db: Db, sourceKey: string, subSourceKey?: string) {
  const [src] = await db.select({ id: s.leadSources.id }).from(s.leadSources).where(eq(s.leadSources.key, sourceKey)).limit(1);
  if (!src) throw new ValidationError(`Unknown lead source: ${sourceKey}`);
  let subSourceId: string | null = null;
  if (subSourceKey) {
    // Sub-source keys are not unique across sources.
    const [sub] = await db.select({ id: s.leadSubsources.id }).from(s.leadSubsources).where(and(eq(s.leadSubsources.sourceId, src.id), eq(s.leadSubsources.key, subSourceKey))).limit(1);
    subSourceId = sub?.id ?? null;
  }
  return { sourceId: src.id, subSourceId };
}

/** Next never-resetting "Lead <n>" number for the org. One atomic statement; a failed insert just skips a number. */
export async function nextLeadNumber(db: Db, organizationId: string | null): Promise<number> {
  const [row] = await db.insert(s.leadCounters).values({ id: newLeadCounterId(), orgKey: organizationId ?? "", lastNumber: 1 } as never)
    .onConflictDoUpdate({ target: s.leadCounters.orgKey, set: { lastNumber: sql`${s.leadCounters.lastNumber} + 1` } }).returning({ n: s.leadCounters.lastNumber });
  return row!.n;
}

type ActivityValues = Omit<typeof s.inquiryActivities.$inferInsert, "id" | "createdAt" | "createdBy" | "inquiryId" | "orderId">;

/** Every activity belongs to a round: unless the caller says otherwise, the inquiry's current order. */
const activityStmt = (db: Db, inq: Pick<InquiryRow, "id" | "currentOrderId" | "organizationId">, a: ActivityValues & { orderId?: string | null }, at: number, by: string | null): Stmt =>
  db.insert(s.inquiryActivities).values({ ...a, id: newActivityId(), inquiryId: inq.id, orderId: a.orderId === undefined ? inq.currentOrderId : a.orderId, organizationId: inq.organizationId, createdAt: at, createdBy: by } as never);

const stillAt = (inq: Pick<InquiryRow, "id" | "updatedAt">) => guard("EXISTS (SELECT 1 FROM inquiries WHERE id = ? AND updated_at = ?)", [inq.id, inq.updatedAt]);
/** Strictly after the loaded stamp, so the next writer's guard can tell this write happened. */
const stampAfter = (inq: Pick<InquiryRow, "updatedAt">, now: number) => Math.max(now, inq.updatedAt + 1);

async function audited(fx: { audit?: AuditHook }, id: string, operation: "create" | "update", changes: Record<string, unknown>) {
  await fx.audit?.({ entity: "inquiries", entityPublicId: id, operation, changes });
}

const safely = (fn: () => void) => { try { fn(); } catch { /* a CRM event must never fail the write it follows */ } };

// ---- create or fold ----

/**
 * Creates the inquiry, or folds a repeat contact into the person's row (any stage). A lost row reopens unless the person has a running plan;
 * a converted row never reopens (they are a customer, their next order is a renewal round). `values` may come from a client; `opts` is
 * server-only (the import's historical date and source details). Only the form's own fields are taken from `values`.
 */
export async function createOrFold(
  db: Db,
  actor: InquiryActor,
  values: Record<string, unknown>,
  opts: { createdAt?: number; details?: Record<string, unknown> } = {},
  fx: InquiryEffects,
): Promise<{ inquiry: InquiryRow; folded: boolean; outcome: FoldOutcome }> {
  let fullName = clean(values.fullName);
  // WhatsApp-only contact: that number is their phone (keeps the phone unique index and dedup working).
  const rawPhone = clean(values.phone) ?? clean(values.whatsappPhone);
  const rawWhatsapp = clean(values.phone) ? clean(values.whatsappPhone) : null;
  const rawEmail = clean(values.email);
  if (!fullName && !rawPhone) throw new ValidationError("Enter a name or phone number");
  const phone = rawPhone ? parsePhone(rawPhone, fx.country) : null;
  const whatsappPhone = rawWhatsapp ? parsePhone(rawWhatsapp, fx.country) : null;
  const email = rawEmail ? parseEmail(rawEmail) : null;

  const sourceKey = String(values.sourceKey ?? "");
  const subSourceKey = typeof values.subSourceKey === "string" && values.subSourceKey ? values.subSourceKey : undefined;
  const subStatus = (values.subStatus ?? null) as SubStatus | null;
  if (subStatus !== null && !(SUB_STATUSES.includes(subStatus) && SUB_STATUS_META[subStatus].pickable && !isClosed(subStatus))) throw new ValidationError("Pick an open starting status");
  const rawMeta = values.metaLeadId;
  const metaLeadId = rawMeta == null || rawMeta === "" ? null : normalizeMeta(rawMeta);
  if (rawMeta != null && rawMeta !== "" && !metaLeadId) throw new ValidationError("Meta lead id must be the 15–17 digit Instant Forms lead id");
  const sourceDetails = { source: sourceKey, ...(subSourceKey ? { subSource: subSourceKey } : {}), ...(opts.details ?? {}) };
  const form: Record<string, unknown> = {};
  for (const f of CREATE_FIELDS) if (values[f] !== undefined) form[f] = f === "quotedPrice" && typeof values[f] === "number" ? (values[f] as number).toFixed(2) : values[f];
  const followUp = typeof values.nextFollowUpAt === "number" && Number.isFinite(values.nextFollowUpAt) ? values.nextFollowUpAt : null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const at = nowOf(fx);
    const { match, conflictWith } = await findMatch(db, phone, email, undefined, whatsappPhone);
    if (match) {
      if (!sees(actor.visible, match.organizationId)) throw hiddenContact();
      const done = await fold(db, actor, match, conflictWith, { fullName, phone, whatsappPhone, email, sourceKey, subSourceKey, notes: values.notes, metaLeadId, sourceDetails, form }, fx, at);
      if (done) return done;
      continue;
    }

    const zoneIdP = typeof form.postalCode === "string" && form.postalCode ? fx.zoneFor(form.postalCode) : Promise.resolve(null);
    const { sourceId, subSourceId } = await resolveSource(db, sourceKey, subSourceKey);
    const currentOwner = (await inquiryOwnerD1(db, sourceId, sourceKey, actor.id, fx.roll)) ?? (await fx.systemUserId());
    const zoneId = await zoneIdP;
    // Stamped like orders: left null, the lead drops out of every org-scoped analytics view.
    const organizationId = await defaultOrgIdD1(db);
    let leadNumber: number | null = null;
    if (!fullName) {
      leadNumber = await nextLeadNumber(db, organizationId);
      fullName = generatedLeadName(leadNumber);
    }
    const id = newInquiryId();
    const createdAt = typeof opts.createdAt === "number" ? opts.createdAt : at;
    const row = {
      ...form, id, fullName, leadNumber, phone, whatsappPhone, email, metaLeadId, stage: stageFor(subStatus), subStatus, nextFollowUpAt: followUp,
      sourceId, subSourceId, currentOwner, zoneId, organizationId, createdAt, updatedAt: at, createdBy: actor.id, updatedBy: actor.id,
    };
    try {
      await commit(db, [
        db.insert(s.inquiries).values(row as never),
        activityStmt(db, { id, currentOrderId: null, organizationId }, { type: "created", toStage: stageFor(subStatus), toSubStatus: subStatus, details: { origin: "lead", ...sourceDetails } }, createdAt, actor.id),
      ], changed);
    } catch (e) {
      // A concurrent insert for the same person won the race: fold into it on the next pass.
      if (isContactConflict(e)) continue;
      throw e;
    }
    const [inq] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, id)).limit(1);
    if (inq!.metaLeadId) safely(() => fx.meta?.created?.(inq!));
    await audited(fx, id, "create", { ...row });
    return { inquiry: inq!, folded: false, outcome: "created" };
  }
  throw changed();
}

const normalizeMeta = (raw: unknown): string | null => normalizeMetaLeadId(typeof raw === "string" || typeof raw === "number" ? raw : "");

async function hasLivePlan(db: Db, inq: InquiryRow): Promise<boolean> {
  const live = inArray(s.orders.status, ["active", "paused"]);
  if (inq.customerId != null) return !!(await db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.userId, inq.customerId), live)).limit(1))[0];
  const who = [inq.email ? eq(sql`lower(${s.users.email})`, inq.email.toLowerCase()) : undefined, inq.phone ? eq(s.users.phone, inq.phone) : undefined].filter((p): p is SQL => !!p);
  if (!who.length) return false;
  return !!(await db.select({ id: s.orders.id }).from(s.orders).innerJoin(s.users, eq(s.users.id, s.orders.userId)).where(and(or(...who), live)).limit(1))[0];
}

type FoldIn = {
  fullName: string | null; phone: string | null; whatsappPhone: string | null; email: string | null; sourceKey: string; subSourceKey?: string; notes: unknown;
  metaLeadId: string | null; sourceDetails: Record<string, unknown>; form: Record<string, unknown>;
};

/** One batch: the optional reopen, the filled-in fields, and the re-inquiry log. Returns null when another writer changed the row first (the caller retries). */
async function fold(db: Db, actor: InquiryActor, existing: InquiryRow, conflictWith: InquiryRow | null, v: FoldIn, fx: InquiryEffects, now: number) {
  // Reopening needs the row's identifiers free among open rows; a pre-merge open twin keeps the lead and this contact is flagged for staff.
  const openTwin = existing.stage === "lost" ? await findOpenMatch(db, existing.phone, existing.email, existing.id, existing.whatsappPhone) : null;
  if (openTwin) conflictWith = conflictWith ?? openTwin;
  const reopen = existing.stage === "lost" && !openTwin && !(await hasLivePlan(db, existing));
  const base: InquiryRow = reopen ? { ...existing, subStatus: null, stage: stageFor(null), lostReason: null, nextFollowUpAt: null } : existing;

  const incoming: Partial<InquiryRow> = { fullName: v.fullName, phone: v.phone, whatsappPhone: v.whatsappPhone, email: v.email };
  for (const f of FILLABLE_FIELDS) if (f in v.form) (incoming as Record<string, unknown>)[f] = v.form[f];
  const { patch, skipped } = await fillEmpty(db, base, incoming);
  if (patch.postalCode && base.zoneId == null) {
    const zoneId = await fx.zoneFor(patch.postalCode);
    if (zoneId != null) patch.zoneId = zoneId;
  }
  if (v.metaLeadId && !base.metaLeadId) patch.metaLeadId = v.metaLeadId;

  const at = stampAfter(existing, now);
  const reopenPatch = reopen ? { subStatus: null, stage: stageFor(null), lostReason: null, nextFollowUpAt: null } : {};
  const writes = { ...reopenPatch, ...patch };
  const stmts: Stmt[] = [stillAt(existing)];
  if (Object.keys(writes).length) stmts.push(db.update(s.inquiries).set({ ...writes, updatedAt: at, updatedBy: actor.id } as never).where(eq(s.inquiries.id, existing.id)));
  // Activities carry rising stamps: the list sorts by time, and a tie would order them arbitrarily.
  let tick = now;
  const next = () => tick++;
  if (reopen) stmts.push(activityStmt(db, existing, { type: "stage_change", fromStage: existing.stage, toStage: stageFor(null), fromSubStatus: existing.subStatus, toSubStatus: null }, next(), actor.id));
  if (conflictWith || skipped.length) {
    stmts.push(activityStmt(db, existing, {
      type: "match_conflict", note: "This contact also matches another inquiry. Check whether they are the same person.",
      // The log is read by staff of this row's client: a twin in a client the actor cannot see is flagged, never named.
      details: { ...(conflictWith ? (sees(actor.visible, conflictWith.organizationId) ? { conflictWith: conflictWith.id } : { conflictHidden: true }) : {}), ...(skipped.length ? { skipped } : {}) },
    }, next(), actor.id));
  }
  const [src] = await db.select({ label: s.leadSources.label }).from(s.leadSources).where(eq(s.leadSources.key, v.sourceKey)).limit(1);
  const parts = [`Re-inquiry via ${src?.label ?? v.sourceKey}${v.subSourceKey ? ` (${v.subSourceKey})` : ""}`];
  if (v.phone && (existing.phone ?? "").toLowerCase() !== v.phone.toLowerCase()) parts.push(`phone ${v.phone}`);
  if (v.email && (existing.email ?? "").toLowerCase() !== v.email.toLowerCase()) parts.push(`email ${v.email}`);
  const message = typeof v.notes === "string" && v.notes.trim() ? `\n${v.notes.trim()}` : "";
  stmts.push(activityStmt(db, existing, { type: "reinquiry", note: parts.join(" · ") + message, details: { ...v.sourceDetails, ...(reopen ? { reopened: true } : {}) } }, next(), actor.id));
  try {
    await commit(db, stmts, changed);
  } catch (e) {
    if (e instanceof ConflictError) return null;
    throw e;
  }
  const [inq] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, existing.id)).limit(1);
  if (reopen && existing.metaLeadId) safely(() => fx.meta?.status?.(existing, null));
  if (patch.metaLeadId) safely(() => fx.meta?.created?.(inq!));
  await audited(fx, existing.id, "update", writes);
  return { inquiry: inq!, folded: true, outcome: (reopen ? "reopened" : "folded") as FoldOutcome };
}

export async function create(db: Db, actor: InquiryActor, values: Record<string, unknown>, fx: InquiryEffects): Promise<InquiryRow> {
  return (await createOrFold(db, actor, values, {}, fx)).inquiry;
}

// ---- edits ----

/** Attach or clear a Meta Instant Forms lead id. Fires CRM Lead once when first set. Clearing is allowed so staff can fix a paste typo before convert. */
export async function setMetaLeadId(db: Db, actor: InquiryActor, id: string, raw: string | null, fx: InquiryEffects): Promise<InquiryRow> {
  const inq = await readInquiry(db, actor, id);
  const next = raw == null || !raw.trim() ? null : normalizeMeta(raw);
  if (raw != null && raw.trim() && !next) throw new ValidationError("Meta lead id must be the 15–17 digit Instant Forms lead id");
  if ((inq.metaLeadId ?? null) === next) return inq;
  await commit(db, [stillAt(inq), db.update(s.inquiries).set({ metaLeadId: next, updatedAt: stampAfter(inq, nowOf(fx)), updatedBy: actor.id } as never).where(eq(s.inquiries.id, inq.id))], changed);
  const updated = await readInquiry(db, actor, id);
  if (next && !inq.metaLeadId) safely(() => fx.meta?.created?.(updated));
  await audited(fx, id, "update", { metaLeadId: next });
  return updated;
}

/** Edits who the lead is. An absent key is unchanged; null/blank clears it. A blank name keeps a generated one, or gets a new "Lead <n>" when a phone remains. */
export async function updateContact(
  db: Db, actor: InquiryActor, id: string,
  input: { fullName?: string | null; phone?: string | null; whatsappPhone?: string | null; email?: string | null },
  fx: InquiryEffects,
): Promise<InquiryRow> {
  const inq = await readInquiry(db, actor, id);
  if (inq.stage === "converted") throw new ValidationError("A converted inquiry cannot be edited");
  const text = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);
  const pick = <K extends keyof typeof input>(k: K, parse: (raw: string) => string, current: string | null) => {
    if (!(k in input)) return current;
    const raw = text(input[k]);
    return raw ? parse(raw) : null;
  };
  const phone = pick("phone", (raw) => parsePhone(raw, fx.country), inq.phone);
  const whatsappPhone = pick("whatsappPhone", (raw) => parsePhone(raw, fx.country), inq.whatsappPhone);
  const email = pick("email", parseEmail, inq.email);

  let fullName = "fullName" in input ? text(input.fullName) : inq.fullName;
  let leadNumber = inq.leadNumber;
  if (!fullName) {
    if (isQuickAdd(inq)) fullName = inq.fullName;
    else if (phone) {
      leadNumber = await nextLeadNumber(db, inq.organizationId);
      fullName = generatedLeadName(leadNumber);
    } else throw new ValidationError("Enter a name or phone number");
  }

  // One row per person, any stage: a changed contact may not belong to another inquiry.
  const contactChanged = phone !== inq.phone || whatsappPhone !== inq.whatsappPhone || email !== inq.email;
  const collision = (o: { id: string; organizationId: string | null }) => contactTaken(actor, o, (id) => `Contact belongs to inquiry ${id}`);
  const other = contactChanged ? (await findMatch(db, phone, email, inq.id, whatsappPhone)).match : null;
  if (other) throw collision(other);

  const labels = { fullName: "Name", phone: "Phone", whatsappPhone: "WhatsApp", email: "Email" } as const;
  const next = { fullName, phone, whatsappPhone, email };
  const changes = (Object.keys(labels) as (keyof typeof labels)[]).filter((k) => (inq[k] ?? null) !== (next[k] ?? null)).map((k) => `${labels[k]} changed from ${inq[k] ?? "blank"} to ${next[k] ?? "blank"}`);
  if (!changes.length) return inq;

  const at = nowOf(fx);
  try {
    await commit(db, [
      stillAt(inq),
      db.update(s.inquiries).set({ ...next, leadNumber, updatedAt: stampAfter(inq, at), updatedBy: actor.id } as never).where(eq(s.inquiries.id, inq.id)),
      activityStmt(db, inq, { type: "note", note: changes.join(" · ") }, at, actor.id),
    ], changed);
  } catch (e) {
    if (isContactConflict(e)) {
      const { match: winner } = await findMatch(db, phone, email, inq.id, whatsappPhone);
      if (winner) throw collision(winner);
    }
    throw e;
  }
  await audited(fx, id, "update", next);
  return readInquiry(db, actor, id);
}

const dateOf = (at: number) => new Date(at).toISOString().slice(0, 10);

export async function addNote(db: Db, actor: InquiryActor, id: string, note: string, nextFollowUpAt: number | undefined, fx: { now?: number; audit?: AuditHook } = {}): Promise<void> {
  assertFiniteFollowUp(nextFollowUpAt);
  const inq = await readInquiry(db, actor, id);
  const at = nowOf(fx);
  await commit(db, [
    stillAt(inq),
    activityStmt(db, inq, { type: "note", note, nextFollowUpAt: nextFollowUpAt ?? null }, at, actor.id),
    ...(nextFollowUpAt != null ? [db.update(s.inquiries).set({ nextFollowUpAt, updatedAt: stampAfter(inq, at), updatedBy: actor.id } as never).where(eq(s.inquiries.id, inq.id))] : []),
  ], changed);
  if (nextFollowUpAt != null) await audited(fx, id, "update", { nextFollowUpAt, followUpOn: dateOf(nextFollowUpAt) });
}

export async function logActivity(
  db: Db, actor: InquiryActor, id: string,
  input: { type: ActivityType; outcome?: string; note?: string; nextFollowUpAt?: number; amount?: number },
  fx: { now?: number; audit?: AuditHook } = {},
): Promise<void> {
  assertFiniteFollowUp(input.nextFollowUpAt);
  const inq = await readInquiry(db, actor, id);
  if (input.nextFollowUpAt != null && (inq.stage === "converted" || isClosed(inq.subStatus as SubStatus | null))) throw new ValidationError("A closed lead cannot have a follow-up");
  const at = nowOf(fx);
  await commit(db, [
    stillAt(inq),
    // Minor units; currency is the app's, resolved at display time.
    activityStmt(db, inq, { type: input.type, note: input.note ?? null, outcome: input.outcome ?? null, nextFollowUpAt: input.nextFollowUpAt ?? null, amount: input.amount ?? null }, at, actor.id),
    ...(input.nextFollowUpAt != null ? [db.update(s.inquiries).set({ nextFollowUpAt: input.nextFollowUpAt, updatedAt: stampAfter(inq, at), updatedBy: actor.id } as never).where(eq(s.inquiries.id, inq.id))] : []),
  ], changed);
  if (input.nextFollowUpAt != null) await audited(fx, id, "update", { nextFollowUpAt: input.nextFollowUpAt });
}

export async function clearFollowUp(db: Db, actor: InquiryActor, id: string, fx: { now?: number; audit?: AuditHook } = {}): Promise<void> {
  const inq = await readInquiry(db, actor, id);
  if (inq.stage === "converted") throw new ValidationError("A converted inquiry cannot change its follow-up");
  if (inq.nextFollowUpAt == null) throw new ValidationError("No follow-up is scheduled");
  const at = nowOf(fx);
  await commit(db, [
    stillAt(inq),
    db.update(s.inquiries).set({ nextFollowUpAt: null, updatedAt: stampAfter(inq, at), updatedBy: actor.id } as never).where(eq(s.inquiries.id, inq.id)),
    activityStmt(db, inq, { type: "callback", note: "Follow-up done", nextFollowUpAt: null }, at, actor.id),
  ], changed);
  await audited(fx, id, "update", { nextFollowUpAt: null });
}

export async function setStatus(
  db: Db, actor: InquiryActor, id: string,
  input: { subStatus: SubStatus | null; note?: string; nextFollowUpAt?: number | null; lostReason?: LostReason },
  fx: Pick<InquiryEffects, "now" | "meta" | "audit"> = {},
): Promise<{ previous: SubStatus | null }> {
  const current = await readInquiry(db, actor, id);
  if (current.stage === "converted") throw new ValidationError("A converted inquiry cannot change status");
  const previous = current.subStatus as SubStatus | null;
  const to = input.subStatus;
  assertTransition(previous, to);
  assertFiniteFollowUp(input.nextFollowUpAt);
  if (to === null && previous !== null && isClosed(previous)) {
    const other = await findOpenMatch(db, current.phone, current.email, current.id);
    if (other) throw new ValidationError(`Another open lead has this phone or email (${other.id}). Open that lead instead.`);
  }
  const note = input.note?.trim() || null;
  if (previous === to && !note && input.nextFollowUpAt === undefined) return { previous };

  let lostReason: LostReason | null = null;
  if (to === "undeliverable") lostReason = "out_of_zone";
  else if (to === "lost") {
    if (!input.lostReason) throw new ValidationError("A reason is required to mark an inquiry lost");
    lostReason = input.lostReason;
  }
  const nextFollowUpAt = isClosed(to) ? null : input.nextFollowUpAt === undefined ? current.nextFollowUpAt : input.nextFollowUpAt;
  const stage = stageFor(to);
  const at = nowOf(fx);
  await commit(db, [
    stillAt(current),
    db.update(s.inquiries).set({ subStatus: to, stage, lostReason, nextFollowUpAt, updatedAt: stampAfter(current, at), updatedBy: actor.id } as never).where(eq(s.inquiries.id, current.id)),
    activityStmt(db, current, { type: "stage_change", fromStage: current.stage, toStage: stage, fromSubStatus: previous, toSubStatus: to, note, nextFollowUpAt }, at, actor.id),
  ], changed);
  if (previous !== to) safely(() => fx.meta?.status?.(current, to));
  await audited(fx, id, "update", { subStatus: to, stage, lostReason, nextFollowUpAt });
  return { previous };
}

export async function markLost(db: Db, actor: InquiryActor, id: string, reason: LostReason, note: string | undefined, fx: Pick<InquiryEffects, "now" | "meta" | "audit"> = {}): Promise<void> {
  await setStatus(db, actor, id, { subStatus: "lost", lostReason: reason, note }, fx);
}

// shortcut: legacy stage wrapper for the import route; delete once it uses setStatus.
export async function changeStage(db: Db, actor: InquiryActor, id: string, toStage: InquiryStage, fx: Pick<InquiryEffects, "now" | "meta" | "audit"> = {}): Promise<{ previous: InquiryStage }> {
  const current = await readInquiry(db, actor, id);
  const previous = current.stage;
  if (toStage === previous) return { previous };
  if (toStage === "converted") throw new ValidationError("Convert the inquiry to record a plan or trial");
  if (toStage === "lost") {
    await setStatus(db, actor, id, { subStatus: "lost", lostReason: "other" }, fx);
    return { previous };
  }
  const sub = ({ new: null, contacted: "responded", quoted: "expected", follow_up: "persistent" } as const)[toStage];
  await setStatus(db, actor, id, { subStatus: sub }, fx);
  return { previous };
}

// ---- reassign ----

async function reassignOne(db: Db, actor: InquiryActor, id: string, owner: { id: string }, fx: { now?: number; audit?: AuditHook }) {
  const before = await readInquiry(db, actor, id);
  if (before.currentOwner === owner.id) return;
  const at = nowOf(fx);
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM inquiries WHERE id = ? AND current_owner IS ?)", [before.id, before.currentOwner]),
    db.update(s.inquiries).set({ currentOwner: owner.id, updatedAt: stampAfter(before, at), updatedBy: actor.id } as never).where(eq(s.inquiries.id, before.id)),
    activityStmt(db, before, { type: "reassigned", details: { from: before.currentOwner, to: owner.id } }, at, actor.id),
  ], changed);
  await audited(fx, id, "update", { currentOwner: owner.id });
}

/** `assertReassign` is the caller's "may reassign" permission check: required, and it runs before anything else. */
export async function reassign(db: Db, actor: InquiryActor, id: string, ownerId: string, fx: { now?: number; audit?: AuditHook; assertReassign: () => Promise<void> }): Promise<void> {
  await fx.assertReassign();
  const owner = await assignableOwnerD1(db, ownerId);
  await reassignOne(db, actor, id, owner, fx);
}

/** Bulk reassign from the list selection. Every id must be visible before any row moves; then one batch per row. */
export async function reassignMany(db: Db, actor: InquiryActor, ids: string[], ownerId: string, fx: { now?: number; audit?: AuditHook; assertReassign: () => Promise<void> }): Promise<number> {
  await fx.assertReassign();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return 0;
  if (unique.length > 200) throw new ValidationError("Reassign at most 200 inquiries at a time");
  const owner = await assignableOwnerD1(db, ownerId);
  await assertInquiriesVisible(db, unique, actor.visible);
  for (const id of unique) await reassignOne(db, actor, id, owner, fx);
  return unique.length;
}

// ---- convert ----

async function assertNoLiveOrderForPhone(db: Db, phone: string): Promise<void> {
  const trimmed = phone.trim();
  if (!trimmed) return;
  const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.phone, trimmed)).limit(1);
  if (!user) return;
  const [live] = await db.select({ deploymentId: s.orders.deploymentId, status: s.orders.status }).from(s.orders).where(and(eq(s.orders.userId, user.id), inArray(s.orders.status, [...LIVE]))).limit(1);
  if (live) throw new ValidationError(`This customer already has a ${live.status} order (${live.deploymentId}). Open that order instead of converting again.`);
}

/** The order path (pricing, tax, payment, the inquiry link) stays in createOrder; these are its seams. */
export type ConvertEffects = Pick<InquiryEffects, "now" | "meta"> & {
  /** Refuses a postal code nobody delivers to. */
  assertServiceable(contact: { postalCode: string; addressLine?: string; city?: string }): Promise<void>;
  assertOnePerson(input: Record<string, unknown>): void;
  createOrder(input: Record<string, unknown>, opts: { actorId: string | null; staffCreated: true; allowCustomMeal?: boolean; basePriceOverride?: number; inquiryId: string }): Promise<{ deploymentId: string; publicId: string; paymentPublicId: string }>;
};

type ConvertInput = { contact: { fullName: string; phone?: string; email?: string; postalCode: string; addressLine?: string; city?: string } } & Record<string, unknown>;

export async function convert(
  db: Db, actor: InquiryActor, id: string, orderInput: ConvertInput,
  opts: { allowAdditionalOrder?: boolean; allowCustomMeal?: boolean; basePriceOverride?: number } | undefined,
  fx: ConvertEffects,
) {
  const inq = await readInquiry(db, actor, id);
  // A converted inquiry is a customer's row: converting again books their next round (a renewal).
  const repeat = inq.stage === "converted";
  const contactPhone = orderInput.contact.phone?.trim();
  const contactEmail = orderInput.contact.email?.trim();
  if (!orderInput.contact.fullName?.trim()) throw new ValidationError("Name is required");
  // A generated "Lead <n>" must never become a customer's name.
  if (looksGeneratedName(orderInput.contact.fullName)) throw new ValidationError("Add the customer's real name before converting");
  if (!contactPhone) throw new ValidationError("Phone is required");
  if (!contactEmail) throw new ValidationError("Email is required");

  // Contact is the person's identity from here on: it must not belong to a different open lead.
  const other = await findOpenMatch(db, contactPhone, contactEmail, inq.id);
  if (other) throw new ValidationError(`This phone or email belongs to another open lead (${other.id}). Open that lead instead.`);
  // A live subscription on this phone usually means the order was placed another way: staff open that order instead of minting a duplicate.
  if (!opts?.allowAdditionalOrder) await assertNoLiveOrderForPhone(db, contactPhone);
  // An out-of-zone lead stays an inquiry (the same line public checkout draws).
  await fx.assertServiceable(orderInput.contact);
  fx.assertOnePerson(orderInput);

  const result = await fx.createOrder({ ...orderInput, currentOwner: inq.currentOwner }, {
    actorId: actor.id, staffCreated: true, allowCustomMeal: opts?.allowCustomMeal, basePriceOverride: opts?.basePriceOverride, inquiryId: inq.id,
  });
  // createOrder's recordPurchase wrote the link, status and converted/renewed activity.
  if (repeat) return result;
  // Instant Forms "qualified leads" optimization reads this event.
  safely(() => fx.meta?.qualified?.({ publicId: inq.id, metaLeadId: inq.metaLeadId, email: contactEmail, phone: contactPhone, fullName: orderInput.contact.fullName.trim() }));
  const [order] = await db.select({ userId: s.orders.userId, name: s.users.name, planType: s.plans.planType }).from(s.orders)
    .leftJoin(s.users, eq(s.users.id, s.orders.userId)).leftJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(eq(s.orders.deploymentId, result.deploymentId)).limit(1);
  if (order?.userId != null) {
    const notice = await noticeStatementsD1(db, {
      event: "inquiry_converted",
      recipientId: order.userId,
      title: "Welcome to TiffinGrab",
      body: `Your order ${result.deploymentId} is set up. Manage your tiffins from your account.`,
      href: "/me/deliveries",
      data: { order: orderTemplateVars(result.deploymentId, order.name), ...orderBrand(order.planType) },
      dedupeKey: `inquiry_converted:${inq.id}:customer`,
    }, { now: fx.now });
    await commit(db, notice, changed);
  }
  return result;
}

// ---- readers ----

export type PipelineSortColumn = "name" | "owner" | "stage" | "source" | "lastTouch" | "nextAction" | "nextFollowUp" | "created";
export type QueueTab = "due" | "overdue" | "upcoming" | "open" | "closed" | "quick";

const openSql = sql`${s.inquiries.stage} not in ('converted', 'lost')`;

/** SQL twin of isQuickAdd: open, generated name not yet replaced. */
export const quickAddSql = sql`(${openSql} and ${s.inquiries.leadNumber} is not null and ${s.inquiries.fullName} = 'Lead ' || ${s.inquiries.leadNumber})`;

/** Same buckets as the Inquiries KPI cards. `all` is their union (null sub-status on a closed stage is in none of them). */
export const INQUIRY_BUCKETS = ["lead", "follow_up", "took", "lost"] as const;
export type InquiryBucket = (typeof INQUIRY_BUCKETS)[number];
const inquirySubs = (f: (x: SubStatus) => boolean) => inArray(s.inquiries.subStatus, SUB_STATUSES.filter(f));

export function inquiryBucketWhere(bucket: InquiryBucket | "all"): SQL {
  const one = (b: InquiryBucket): SQL => {
    switch (b) {
      case "lead": return or(and(isNull(s.inquiries.subStatus), notInArray(s.inquiries.stage, ["converted", "lost"])), inquirySubs((x) => !isClosed(x) && groupFor(x) === "lead"))!;
      case "follow_up": return inquirySubs((x) => !isClosed(x) && groupFor(x) === "follow_up");
      case "took": return inquirySubs((x) => x === "took_plan" || x === "took_trial");
      case "lost": return inquirySubs((x) => x === "lost" || x === "undeliverable");
    }
  };
  if (bucket === "all") return or(...INQUIRY_BUCKETS.map(one))!;
  return one(bucket);
}

function queuePredicate(tab: QueueTab, dayStart: number, dayEnd: number): SQL {
  const next = s.inquiries.nextFollowUpAt;
  switch (tab) {
    case "due": return sql`(${openSql} and (${next} is null or (${next} >= ${dayStart} and ${next} < ${dayEnd})))`;
    case "overdue": return sql`(${openSql} and ${next} < ${dayStart})`;
    case "upcoming": return sql`(${openSql} and ${next} >= ${dayEnd})`;
    case "open": return openSql;
    case "closed": return sql`not (${openSql})`;
    case "quick": return quickAddSql;
  }
}

export function computeOverdue(stage: string, nextFollowUpAt: number | null, now: number): boolean {
  if (nextFollowUpAt == null) return false;
  if (stage === "converted" || stage === "lost") return false;
  return nextFollowUpAt < now;
}

// FK facets carry public ids / keys in the URL, resolved by scalar subquery so no internal id leaks into a link.
function inquiriesResolver(db: Db) {
  const base = columnResolver({ stage: s.inquiries.stage, lostReason: s.inquiries.lostReason, createdAt: s.inquiries.createdAt, fullName: s.inquiries.fullName, phone: s.inquiries.phone, email: s.inquiries.email }, "sqlite");
  const valuesOf = (f: FilterCondition) => (f.operator === "in" ? (f.value as string[]) : [f.value as string]);
  return (f: FilterCondition) => {
    if (f.field === "subStatus") {
      const vals = valuesOf(f);
      const real = vals.filter((v) => v !== "none") as SubStatus[];
      return or(vals.includes("none") ? isNull(s.inquiries.subStatus) : undefined, real.length ? inArray(s.inquiries.subStatus, real) : undefined)!;
    }
    if (f.field === "zone") return inArray(s.inquiries.zoneId, db.select({ id: s.deliveryZones.id }).from(s.deliveryZones).where(inArray(s.deliveryZones.name, valuesOf(f))));
    if (f.field === "owner") return inArray(s.inquiries.currentOwner, db.select({ id: s.users.id }).from(s.users).where(inArray(s.users.id, valuesOf(f))));
    if (f.field === "source") return inArray(s.inquiries.sourceId, db.select({ id: s.leadSources.id }).from(s.leadSources).where(inArray(s.leadSources.key, valuesOf(f))));
    if (f.field === "subsource") return inArray(s.inquiries.subSourceId, db.select({ id: s.leadSubsources.id }).from(s.leadSubsources).where(inArray(s.leadSubsources.key, valuesOf(f))));
    return base(f);
  };
}

const recommendCur = alias(s.inquiries, "cur");

const recommendedQueue = (db: Db, visible: Visible, condition: Condition | undefined, dayStart: number, dayEnd: number) =>
  and(orgScope(s.inquiries.organizationId, visible), conditionToSql(condition, inquiriesResolver(db)), or(queuePredicate("overdue", dayStart, dayEnd), queuePredicate("due", dayStart, dayEnd)));

/** The recommended-lead order, shared by nextLead (cycle) and recommendedLeads (list) so they cannot diverge. */
function recommendedOrder(tb: typeof s.inquiries | typeof recommendCur, dayStart: number, dayEnd: number): SQL[] {
  const rank = sql`case
      when not (${tb.stage} not in ('converted', 'lost')) then 4
      when ${tb.nextFollowUpAt} < ${dayStart} then 0
      when ${tb.nextFollowUpAt} < ${dayEnd} then 1
      when ${tb.nextFollowUpAt} is not null then 4
      when ${tb.leadNumber} is not null and ${tb.fullName} = 'Lead ' || ${tb.leadNumber} then 2
      else 3 end`;
  return [rank, sql`coalesce(${tb.nextFollowUpAt}, 0)`, sql`${tb.createdAt}`, sql`${tb.id}`];
}

/** Row-value of `id` in the recommended order, for `>`/`<` comparisons against other leads. */
function recommendedPosition(id: string, dayStart: number, dayEnd: number) {
  const mine = sql`(${sql.join(recommendedOrder(s.inquiries, dayStart, dayEnd), sql`, `)})`;
  const theirs = sql`(select ${sql.join(recommendedOrder(recommendCur, dayStart, dayEnd), sql`, `)} from ${s.inquiries} as "cur" where ${recommendCur.id} = ${id})`;
  return { mine, theirs };
}

/** Inquiries in the visible orgs matching the list's filters and tab, newest first. */
export async function listContacts(db: Db, visible: Visible, condition?: Condition, queue?: { tab: QueueTab; dayStart: number; dayEnd: number }, bucket?: SQL) {
  if (noVisibleOrgs(visible)) return [];
  // shortcut: one query capped at 10k inquiries; page through it if the book outgrows that.
  return db.select({ fullName: s.inquiries.fullName, email: s.inquiries.email, phone: s.inquiries.phone }).from(s.inquiries)
    .where(and(orgScope(s.inquiries.organizationId, visible), conditionToSql(condition, inquiriesResolver(db)), queue ? queuePredicate(queue.tab, queue.dayStart, queue.dayEnd) : undefined, bucket))
    .orderBy(desc(s.inquiries.createdAt)).limit(10_000);
}

const parseJson = <T>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** `bucket`: a KPI bucket. When set, the follow-up queue is not applied (the card counted every matching inquiry). */
export async function listForPipeline(
  db: Db, visible: Visible, condition: Condition | undefined, page: PageRequest,
  sort: SortState<PipelineSortColumn> = { column: "created", dir: "desc" },
  queue?: { tab: QueueTab; dayStart: number; dayEnd: number }, bucket?: SQL, now = Date.now(),
) {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };
  const where = and(orgScope(s.inquiries.organizationId, visible), conditionToSql(condition, inquiriesResolver(db)), queue ? queuePredicate(queue.tab, queue.dayStart, queue.dayEnd) : undefined, bucket);
  const weekAgo = now - REINQUIRY_RECENT_DAYS * 86_400_000;
  const agg = db.select({ inquiryId: s.inquiryActivities.inquiryId, lastTouchAt: sql<number>`max(${s.inquiryActivities.createdAt})`.as("last_touch_at") }).from(s.inquiryActivities).groupBy(s.inquiryActivities.inquiryId).as("agg");
  const SORT_COL = {
    name: s.inquiries.fullName, stage: s.inquiries.stage, source: s.leadSources.label, created: s.inquiries.createdAt, owner: s.users.name,
    lastTouch: agg.lastTouchAt, nextFollowUp: sql`coalesce(${s.inquiries.nextFollowUpAt}, -1)`,
  } as const;
  const col = SORT_COL[sort.column as keyof typeof SORT_COL] ?? s.inquiries.createdAt;

  const [rows, [counted]] = await Promise.all([
    db.select({
      publicId: s.inquiries.id, fullName: s.inquiries.fullName, phone: s.inquiries.phone, whatsappPhone: s.inquiries.whatsappPhone, email: s.inquiries.email,
      source: s.leadSources.label, subSource: s.leadSubsources.label, stage: s.inquiries.stage, subStatus: s.inquiries.subStatus,
      ownerId: s.users.id, ownerName: s.users.name, createdAt: s.inquiries.createdAt, lastTouchAt: agg.lastTouchAt, nextFollowUpAt: s.inquiries.nextFollowUpAt,
      planInterest: s.inquiries.planInterest, mealSizeInterest: s.inquiries.mealSizeInterest, quotedPrice: s.inquiries.quotedPrice,
      attempts: sql<number>`(select count(*) from inquiry_activities a where a.inquiry_id = ${s.inquiries.id} and a.type = 'call')`,
      // Falls back to the note typed on the create form, which lives on the inquiry, not in an activity.
      lastNote: sql<string | null>`coalesce((select a.note from inquiry_activities a where a.inquiry_id = ${s.inquiries.id} and a.note is not null order by a.created_at desc limit 1), nullif(trim(${s.inquiries.notes}), ''))`,
      lastNoteAt: sql<number | null>`(select a.created_at from inquiry_activities a where a.inquiry_id = ${s.inquiries.id} and a.note is not null order by a.created_at desc limit 1)`,
      lastNoteBy: sql<string | null>`(select u.name from inquiry_activities a left join users u on u.id = a.created_by where a.inquiry_id = ${s.inquiries.id} and a.note is not null order by a.created_at desc limit 1)`,
      // Re-inquiries: how many, how many this week, the latest, and the source it came through. Older ones read it from their note, "Re-inquiry via <Label>".
      reinquiry: sql<string>`(select json_object('count', count(*), 'recent7', coalesce(sum(a.created_at >= ${weekAgo}), 0), 'lastAt', max(a.created_at)) from inquiry_activities a where a.inquiry_id = ${s.inquiries.id} and a.type = 'reinquiry')`,
      reinquirySource: sql<string | null>`(select (select json_object('key', s.key, 'label', s.label) from lead_sources s where s.key = coalesce(
          (select s1.key from lead_sources s1 where s1.key = l.details ->> '$.source'),
          (select s2.key from lead_sources s2 where l.note like 'Re-inquiry via ' || s2.label || '%' order by length(s2.label) desc limit 1)))
        from inquiry_activities l where l.inquiry_id = ${s.inquiries.id} and l.type = 'reinquiry' order by l.created_at desc limit 1)`,
    }).from(s.inquiries)
      .innerJoin(s.leadSources, eq(s.inquiries.sourceId, s.leadSources.id))
      .leftJoin(s.leadSubsources, eq(s.inquiries.subSourceId, s.leadSubsources.id))
      .leftJoin(s.users, eq(s.inquiries.currentOwner, s.users.id))
      .leftJoin(agg, eq(agg.inquiryId, s.inquiries.id))
      .where(where).orderBy(...pageOrderD1(sort.dir, col, s.inquiries.id)).limit(page.size).offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`count(*)` }).from(s.inquiries).where(where),
  ]);

  const items = rows.map(({ reinquiry, reinquirySource, ...r }) => {
    const re = parseJson<{ count: number; recent7: number; lastAt: number | null }>(reinquiry)!;
    const src = parseJson<{ key: string; label: string }>(reinquirySource);
    const lastAt = re.lastAt == null ? null : Number(re.lastAt);
    return {
      ...r,
      attempts: Number(r.attempts),
      overdue: computeOverdue(r.stage, r.nextFollowUpAt, now),
      reinquiry: lastAt == null ? null : { count: Number(re.count), lastAt, sourceLabel: src?.label ?? null, heat: heatOf({ recent7: Number(re.recent7), lastAt, sourceKey: src?.key ?? null }, now) },
    };
  });
  return { items, page: page.page, size: page.size, total: Number(counted?.count ?? 0) };
}

export async function queueCounts(db: Db, visible: Visible, condition: Condition | undefined, dayStart: number, dayEnd: number): Promise<Record<QueueTab, number>> {
  const tabs: QueueTab[] = ["due", "overdue", "upcoming", "open", "closed", "quick"];
  if (noVisibleOrgs(visible)) return Object.fromEntries(tabs.map((t) => [t, 0])) as Record<QueueTab, number>;
  const [row] = await db.select(Object.fromEntries(tabs.map((t) => [t, sql<number>`count(*) filter (where ${queuePredicate(t, dayStart, dayEnd)})`])) as Record<QueueTab, SQL<number>>)
    .from(s.inquiries).where(and(orgScope(s.inquiries.organizationId, visible), conditionToSql(condition, inquiriesResolver(db))));
  return Object.fromEntries(tabs.map((t) => [t, Number(row![t])])) as Record<QueueTab, number>;
}

/**
 * Order: overdue (longest first), due today, untouched quick adds, then other open leads without a date (oldest first).
 * With `from` it cycles and wraps; a lead just worked ranks after the queue, so Next restarts at the top.
 */
export async function nextLead(db: Db, visible: Visible, condition: Condition | undefined, dayStart: number, dayEnd: number, from?: { publicId: string; dir: "next" | "prev" }): Promise<{ publicId: string } | null> {
  if (noVisibleOrgs(visible)) return null;
  const forward = from?.dir !== "prev";
  const pick = async (cursor: SQL | undefined) => (await db.select({ publicId: s.inquiries.id }).from(s.inquiries)
    .where(and(recommendedQueue(db, visible, condition, dayStart, dayEnd), from ? ne(s.inquiries.id, from.publicId) : undefined, cursor))
    .orderBy(...recommendedOrder(s.inquiries, dayStart, dayEnd).map((p) => (forward ? sql`${p} asc` : sql`${p} desc`))).limit(1))[0] ?? null;
  if (!from) return pick(undefined);
  const { mine, theirs } = recommendedPosition(from.publicId, dayStart, dayEnd);
  return (await pick(forward ? sql`${mine} > ${theirs}` : sql`${mine} < ${theirs}`)) ?? pick(undefined);
}

/** The top `limit` leads of the due queue in nextLead's order, and the queue's total, in one query. */
export async function recommendedLeads(db: Db, visible: Visible, condition: Condition | undefined, dayStart: number, dayEnd: number, limit: number): Promise<{ publicIds: string[]; total: number }> {
  if (noVisibleOrgs(visible)) return { publicIds: [], total: 0 };
  const rows = await db.select({ publicId: s.inquiries.id, total: sql<number>`count(*) over()` }).from(s.inquiries)
    .where(recommendedQueue(db, visible, condition, dayStart, dayEnd))
    .orderBy(...recommendedOrder(s.inquiries, dayStart, dayEnd).map((p) => sql`${p} asc`)).limit(limit);
  return { publicIds: rows.map((r) => r.publicId), total: Number(rows[0]?.total ?? 0) };
}

/** `condition` is a list filter (owner, source, ...) resolved like the list's, so cards match the rows. */
export async function groupCounts(db: Db, visible: Visible, where: SQL | undefined, condition?: Condition): Promise<{ lead: number; followUp: number; took: number; lost: number }> {
  if (noVisibleOrgs(visible)) return { lead: 0, followUp: 0, took: 0, lost: 0 };
  const cnt = (p: SQL) => sql<number>`count(*) filter (where ${p})`;
  const [row] = await db.select({ lead: cnt(inquiryBucketWhere("lead")), followUp: cnt(inquiryBucketWhere("follow_up")), took: cnt(inquiryBucketWhere("took")), lost: cnt(inquiryBucketWhere("lost")) })
    .from(s.inquiries).where(and(orgScope(s.inquiries.organizationId, visible), where, conditionToSql(condition, inquiriesResolver(db))));
  return { lead: Number(row!.lead), followUp: Number(row!.followUp), took: Number(row!.took), lost: Number(row!.lost) };
}

const newWhere = (visible: Visible) => and(eq(s.inquiries.stage, "new"), orgScope(s.inquiries.organizationId, visible));

/** Inquiries still in stage `new` (nobody has contacted them), oldest first, across all dates. A row with no organization counts only for "all". */
export async function listNew(db: Db, visible: Visible, limit: number) {
  if (noVisibleOrgs(visible)) return [];
  return db.select({ publicId: s.inquiries.id, fullName: s.inquiries.fullName, phone: s.inquiries.phone, source: sql<string>`coalesce(${s.leadSources.label}, 'No source')`, createdAt: s.inquiries.createdAt })
    .from(s.inquiries)
    // Left join: an inquiry with no source still counts in countNew, so it must list too.
    .leftJoin(s.leadSources, eq(s.inquiries.sourceId, s.leadSources.id))
    .where(newWhere(visible)).orderBy(asc(s.inquiries.createdAt), asc(s.inquiries.id)).limit(limit);
}

export async function countNew(db: Db, visible: Visible): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const [row] = await db.select({ count: sql<number>`count(*)` }).from(s.inquiries).where(newWhere(visible));
  return Number(row?.count ?? 0);
}

export async function listActivities(db: Db, actor: Pick<InquiryActor, "visible">, id: string) {
  const inq = await readInquiry(db, actor, id);
  return db.select({
    ...getTableColumns(s.inquiryActivities),
    actorName: s.users.name, actorEmail: s.users.email, actorRole: s.users.role, orderPublicId: s.orders.id,
    // Rank by placement among the customer's orders, cancelled included, so a round's number never shifts.
    orderRank: sql<number | null>`(case when ${s.orders.id} is null then null else (select count(*) from orders o2 where o2.user_id = ${s.orders.userId} and o2.created_at <= ${s.orders.createdAt}) end)`,
  }).from(s.inquiryActivities)
    .leftJoin(s.users, eq(s.users.id, s.inquiryActivities.createdBy))
    .leftJoin(s.orders, eq(s.orders.id, s.inquiryActivities.orderId))
    .where(eq(s.inquiryActivities.inquiryId, inq.id)).orderBy(desc(s.inquiryActivities.createdAt), desc(s.inquiryActivities.id));
}

export async function findOpenByPhone(db: Db, visible: Visible, phone: string): Promise<{ publicId: string; sourceKey: string; sourceLabel: string; stage: InquiryStage; createdAt: number }[]> {
  if (noVisibleOrgs(visible)) return [];
  return db.select({ publicId: s.inquiries.id, sourceKey: s.leadSources.key, sourceLabel: s.leadSources.label, stage: s.inquiries.stage, createdAt: s.inquiries.createdAt })
    .from(s.inquiries).innerJoin(s.leadSources, eq(s.inquiries.sourceId, s.leadSources.id))
    .where(and(eq(sql`lower(${s.inquiries.phone})`, phone.toLowerCase()), notInArray(s.inquiries.stage, ["converted", "lost"]), orgScope(s.inquiries.organizationId, visible)))
    .orderBy(desc(s.inquiries.createdAt));
}

export async function resolveForSource(
  db: Db, actor: InquiryActor,
  input: {
    phone?: string; whatsappPhone?: string; sourceKey: string; contact: { fullName?: string; email?: string };
    interest?: Record<string, unknown>; pickedId?: string;
    /** Staff are creating an order: a converted inquiry is the customer's row and its next order is a renewal round. */
    forOrder?: boolean;
  },
  fx: InquiryEffects,
): Promise<string> {
  if (input.pickedId) {
    await assertInquiriesVisible(db, [input.pickedId], actor.visible);
    const picked = await readInquiry(db, actor, input.pickedId);
    if (picked.stage === "converted" && !input.forOrder) throw new ValidationError("That inquiry is already converted");
    const phone = input.phone?.trim() ? parsePhone(input.phone.trim(), fx.country) : null;
    const whatsapp = input.whatsappPhone?.trim() ? parsePhone(input.whatsappPhone.trim(), fx.country) : null;
    const email = input.contact.email?.trim() ? parseEmail(input.contact.email.trim()) : null;
    const { match } = await findMatch(db, phone, email, picked.id, whatsapp);
    if (match) throw contactTaken(actor, match, (id) => `This contact belongs to ${id}. Open that inquiry instead.`);
    return picked.id;
  }
  // create() folds into the person's inquiry (phone or email match).
  const inq = await create(db, actor, {
    fullName: input.contact.fullName, phone: input.phone, whatsappPhone: input.whatsappPhone,
    ...(input.contact.email ? { email: input.contact.email } : {}), sourceKey: input.sourceKey, ...(input.interest ?? {}),
  }, fx);
  return inq.id;
}

export type PipelineRow = Awaited<ReturnType<typeof listForPipeline>>["items"][number];
