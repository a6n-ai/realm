import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { findZoneWith, type ZoneEnv } from "@/lib/catalog/zone-match.d1";
import { inquiryOwnerD1 } from "@/lib/staff/default-owner.d1";
import { fillEmpty, findMatch, findOpenMatch, nextLeadNumber, type InquiryRow, type InquiryStage } from "./inquiries.service.d1";
import { FILLABLE_FIELDS, IDENTIFIERS, isEmpty, stageRank, type Fillable, type Identifier, type InquiryEvent } from "./inquiry-core.pure";

// Skipped PG exports:
// - `inquiryRows`, `inquiryActivitiesService` (PG SessionUpdatableService / UpdatableRepository singletons bound to PG `db`).
// - `notifyOwner` (PG enqueues `"in_app"` notifications; D1 has no `notifications` table — in-app notices live in Relay).

export {
  FILLABLE_FIELDS,
  IDENTIFIERS,
  fillEmpty,
  findMatch,
  findOpenMatch,
  isEmpty,
  nextLeadNumber,
  stageRank,
  type Fillable,
  type Identifier,
  type InquiryEvent,
  type InquiryRow,
  type InquiryStage,
};

type ActivityInsert = Omit<typeof s.inquiryActivities.$inferInsert, "id">;

const newActivityId = makePublicId("iac");

const POSTAL_ONLY_ZONE_ENV: ZoneEnv = {
  storeOrigin: async () => null,
  geocode: async () => null,
};

/** Every activity belongs to a round: unless the caller says otherwise, the inquiry's current order. */
export async function addActivity(db: Db, values: ActivityInsert & { id?: string }): Promise<typeof s.inquiryActivities.$inferSelect> {
  let orderId = values.orderId;
  let organizationId = values.organizationId;
  if (orderId === undefined || organizationId === undefined) {
    const [row] = await db
      .select({ currentOrderId: s.inquiries.currentOrderId, organizationId: s.inquiries.organizationId })
      .from(s.inquiries)
      .where(eq(s.inquiries.id, values.inquiryId))
      .limit(1);
    if (orderId === undefined) orderId = row?.currentOrderId ?? null;
    if (organizationId === undefined) organizationId = row?.organizationId ?? null;
  }
  const [created] = await db
    .insert(s.inquiryActivities)
    .values({ ...values, id: values.id ?? newActivityId(), orderId, organizationId } as never)
    .returning();
  return created!;
}

export async function resolveSource(db: Db, sourceKey: string, subSourceKey?: string): Promise<{ sourceId: string; subSourceId: string | null; isInbound: boolean }> {
  const [src] = await db
    .select({ id: s.leadSources.id, isInbound: s.leadSources.isInbound })
    .from(s.leadSources)
    .where(eq(s.leadSources.key, sourceKey))
    .limit(1);
  if (!src) throw new ValidationError(`Unknown lead source: ${sourceKey}`);
  let subSourceId: string | null = null;
  if (subSourceKey) {
    // Sub-source keys are not unique across sources.
    const [sub] = await db
      .select({ id: s.leadSubsources.id })
      .from(s.leadSubsources)
      .where(and(eq(s.leadSubsources.sourceId, src.id), eq(s.leadSubsources.key, subSourceKey)))
      .limit(1);
    subSourceId = sub?.id ?? null;
  }
  return { sourceId: src.id, subSourceId, isInbound: src.isInbound };
}

async function systemUserId(db: Db): Promise<string> {
  const [sys] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.isSystem, true)).limit(1);
  if (!sys) throw new Error("system user not seeded");
  return sys.id;
}

/**
 * Owners are always staff. A staff member adding a lead owns it; otherwise the owner is drawn from
 * the per-source pool, default inquiry pool, active staff roster, or the system user as last resort.
 */
export async function resolveOwner(
  db: Db,
  sourceId: string,
  sourceKey: string,
  actorId: string | null,
  roll = (Date.now() % 1000) / 1000,
): Promise<string> {
  const owner = await inquiryOwnerD1(db, sourceId, sourceKey, actorId, roll);
  return owner ?? systemUserId(db);
}

/** Resolves the active delivery zone covering `postalCode`. Uses postal-prefix matching unless `env` is supplied for circle zones. */
export async function resolveZoneId(
  db: Db,
  postalCode?: string,
  opts: { env?: ZoneEnv; orgId?: string | null; geocode?: boolean } = {},
): Promise<string | null> {
  if (!postalCode) return null;
  const rows = await db.select().from(s.deliveryZones).where(eq(s.deliveryZones.active, true));
  const zones = rows.map((z) => ({
    id: z.id,
    publicId: z.publicId,
    name: z.name,
    radiusKm: z.radiusKm == null ? null : Number(z.radiusKm),
    postalPrefixes: z.postalPrefixes,
    slotWindow: z.slotWindow,
    active: z.active,
    lat: z.lat == null ? null : Number(z.lat),
    lng: z.lng == null ? null : Number(z.lng),
  }));
  const env = opts.env ?? POSTAL_ONLY_ZONE_ENV;
  // The matcher only reads geometry; its Zone type still says bigint ids, but D1 ids are text.
  const hit = (await findZoneWith(env, zones as never, { postalCode }, opts.orgId, { geocode: opts.geocode ?? Boolean(opts.env) })) as unknown as { id: string } | null;
  return hit?.id ?? null;
}
