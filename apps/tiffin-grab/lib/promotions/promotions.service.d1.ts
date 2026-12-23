import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { Brand } from "@/lib/brand";
import { couponStatus } from "@/lib/coupons/status";
import { pickLive } from "./live";

export type Promotion = typeof s.promotions.$inferSelect;
export type PromotionValues = Partial<Omit<Promotion, "id" | "publicId" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy">>;

const newPromotionId = makePublicId("prm");

export const listAllPromotionsD1 = (db: Db, site: Brand): Promise<Promotion[]> =>
  db.select().from(s.promotions).where(eq(s.promotions.site, site)).orderBy(desc(s.promotions.active), desc(s.promotions.priority), desc(s.promotions.updatedAt));

export async function readPromotionD1(db: Db, publicId: string): Promise<Promotion> {
  const [row] = await db.select().from(s.promotions).where(eq(s.promotions.id, publicId)).limit(1);
  if (!row) throw new NotFoundError("Promotion not found");
  return row;
}

/** Live now, strongest first, and a linked code that can no longer be redeemed takes its promotion down with it. */
export async function listLivePromotionsD1(db: Db, site: Brand, now = Date.now()): Promise<Promotion[]> {
  const rows = await db.select().from(s.promotions).where(and(
    eq(s.promotions.active, true),
    eq(s.promotions.site, site),
    sql`(${s.promotions.startsAt} is null or ${s.promotions.startsAt} <= ${now})`,
    sql`(${s.promotions.endsAt} is null or ${s.promotions.endsAt} > ${now})`,
  ));
  const live = pickLive(rows, now);
  const codes = [...new Set(live.flatMap((p) => (p.couponCode ? [p.couponCode.toUpperCase()] : [])))];
  if (codes.length === 0) return live;
  const linked = await db
    .select({ code: s.coupons.code, active: s.coupons.active, startsAt: s.coupons.startsAt, expiresAt: s.coupons.expiresAt, maxRedemptions: s.coupons.maxRedemptions, redemptionCount: s.coupons.redemptionCount })
    .from(s.coupons)
    .where(inArray(sql`upper(${s.coupons.code})`, codes));
  const redeemable = new Set(
    linked.filter((c) => couponStatus(c, now) === "active" && (c.maxRedemptions == null || c.redemptionCount < c.maxRedemptions)).map((c) => c.code.toUpperCase()),
  );
  return live.filter((p) => !p.couponCode || redeemable.has(p.couponCode.toUpperCase()));
}

/** A linked code must be a real, active, customer-facing coupon (never a rep's lane or issued code). */
export async function assertLinkableCouponD1(db: Db, code: string, endsAt: number | null = null): Promise<string> {
  const [c] = await db
    .select({ code: s.coupons.code, expiresAt: s.coupons.expiresAt })
    .from(s.coupons)
    .where(and(sql`upper(${s.coupons.code}) = ${code.trim().toUpperCase()}`, eq(s.coupons.active, true), notInArray(s.coupons.kind, ["rep_daily", "rep_code"])))
    .limit(1);
  if (!c) throw new ValidationError(`Coupon ${code.trim().toUpperCase()} is not an active public coupon`);
  if (c.expiresAt != null && (endsAt == null || endsAt > c.expiresAt)) {
    throw new ValidationError(`Coupon ${c.code} expires ${new Date(c.expiresAt).toISOString().slice(0, 10)}: end the promotion by then`);
  }
  return c.code;
}

/** The caller has checked settings:write and revalidates the public site. */
export async function createPromotionD1(db: Db, values: PromotionValues & { title: string }, actorId: string | null): Promise<Promotion> {
  const now = Date.now();
  const [row] = await db.insert(s.promotions).values({ ...values, id: newPromotionId(), createdAt: now, updatedAt: now, createdBy: actorId, updatedBy: actorId } as never).returning();
  return row!;
}

export async function updatePromotionD1(db: Db, publicId: string, values: PromotionValues, actorId: string | null): Promise<Promotion> {
  const [row] = await db.update(s.promotions).set({ ...values, updatedAt: Date.now(), updatedBy: actorId } as never).where(eq(s.promotions.id, publicId)).returning();
  if (!row) throw new NotFoundError("Promotion not found");
  return row;
}

/** A promotion is never hard-deleted from the UI; switching it off keeps the history. */
export const retirePromotionD1 = (db: Db, publicId: string, actorId: string | null) => updatePromotionD1(db, publicId, { active: false }, actorId);
