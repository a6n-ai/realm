import { NotFoundError, ValidationError } from "@foundry/commons";
import { round2 } from "@foundry/commons/util/money";
import { makePublicId } from "@foundry/database";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { randomInt } from "node:crypto";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CouponKind } from "@/db/schema/coupons.types";
import type { DiscountPolicy } from "@/db/schema/types";
import type { AuditHook } from "@/lib/menu/batch.d1";
import { createCouponPricing, type D1Coupon } from "./coupon-pricing.d1";

export type { D1Coupon };
const newCouponId = makePublicId("cpn");
const num = (v: string | null): number => (v == null ? 0 : Number(v));
const cents = (n: number): number => Math.round(n * 100);

// No 0/O or 1/I: these codes are read out over the phone.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomCode = (length: number): string => Array.from({ length }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

/** Outside things: the discount policy read, the clock and the audit trail. The landing-promo refresh after a last use stays with the redeem caller. */
export type CouponDeps = { discountPolicy: () => Promise<DiscountPolicy>; now?: () => number; audit?: AuditHook };

export interface AvailableCoupon {
  code: string;
  name: string;
  description: string | null;
  kind: CouponKind;
  valuePct: string | null;
  valueAmount: string | null;
  minSubtotal: string | null;
  planTypes: string[];
  allowedPaymentMethods: string[];
  autoApply: boolean;
  expiresAt: number | null;
}

export interface MintRepDailyInput {
  ownerUserId: string;
  /** The code suffix comes from the id's tail. */
  ownerPublicId: string;
  istDate: string;
  capPct: number;
  capAmount: number;
  /** The rep's daily use budget, snapshotted onto maxRedemptions (floored at 1). */
  dailyUses: number;
  expiresAt: number;
}

export interface IssueRepCodeInput {
  ownerUserId: string;
  istDate: string;
  amount: number;
  capPct: number;
  capAmount: number;
  dailyUses: number;
  expiresAt: number;
  note?: string | null;
}

export interface RepCouponToday { code: string; used: number; total: number; capPct: number | null; capAmount: number | null }

const noPolicy = async (): Promise<DiscountPolicy> => ({ enabledKinds: [], repDaily: { enabled: false, defaultCapPct: 0, defaultCapAmount: 0, defaultDailyUses: 1, codeValidityHours: 48, perRep: {} } });

/** A coupon is never removed (redemptions reference it): this switches it off. */
export async function deleteCoupon(db: Db, publicId: string, deps?: Pick<CouponDeps, "audit">): Promise<number> {
  const [row] = await db.update(s.coupons).set({ active: false, updatedAt: Date.now() } as never).where(eq(s.coupons.id, publicId)).returning({ id: s.coupons.id });
  if (!row) throw new NotFoundError("Coupon not found");
  await deps?.audit?.({ entity: "coupons", entityPublicId: publicId, operation: "update", changes: { active: false } });
  return 1;
}

export const findCouponByCode = (db: Db, code: string): Promise<D1Coupon> => createCouponPricing(db, { discountPolicy: noPolicy }).loadByCode(code);

/** Idempotent via the partial unique index (one per rep per allowance day); false when today's coupon already existed. */
export async function mintRepDaily(db: Db, input: MintRepDailyInput, now = Date.now()): Promise<boolean> {
  const suffix = input.ownerPublicId.split("_").at(-1) ?? input.ownerPublicId;
  const inserted = await db.insert(s.coupons).values({
    id: newCouponId(),
    code: `REP-${input.istDate}-${suffix}`,
    kind: "rep_daily",
    name: `Rep daily ${input.istDate}`,
    capPct: input.capPct.toFixed(2),
    capAmount: input.capAmount.toFixed(2),
    // The daily budget (>= 1) is snapshotted here; the redeem batch enforces it atomically. maxPerUser stays 1 so a rep cannot stack their coupon twice onto one customer.
    maxRedemptions: Math.max(1, Math.trunc(input.dailyUses)),
    maxPerUser: 1,
    ownerUserId: input.ownerUserId,
    istDate: input.istDate,
    expiresAt: input.expiresAt,
    active: true,
    config: { kind: "rep_daily" },
    createdAt: now,
    updatedAt: now,
  } as never).onConflictDoNothing().returning({ id: s.coupons.id });
  return inserted.length > 0;
}

/**
 * A one-off code a staff member hands to a customer: a fixed amount within their ceiling, single use, never combinable, counted
 * against their daily budget when issued. The budget check is inside the INSERT (no row = budget spent), so two requests cannot both
 * take the last use. A code collision (about 1 in 1e9) retries with a new code.
 */
export async function issueRepCode(db: Db, input: IssueRepCodeInput, now = Date.now()): Promise<{ code: string; usedToday: number }> {
  const amount = round2(input.amount);
  if (!(amount > 0)) throw new ValidationError("Enter a discount amount");
  if (!(input.capPct > 0) || amount > input.capAmount) throw new ValidationError(`You can give up to $${input.capAmount.toFixed(2)} per discount`);
  const used = await createCouponPricing(db, { discountPolicy: noPolicy }).repUsesToday(input.ownerUserId, input.istDate);
  for (let attempt = 0; ; attempt++) {
    const code = `TG-${randomCode(6)}`;
    try {
      const rows = await db.all<{ id: string }>(sql`
        INSERT INTO coupons (id, created_at, updated_at, code, kind, name, description, value_amount, cap_pct, max_redemptions, redemption_count, stackable, auto_apply, visible, plan_types, allowed_payment_methods, owner_user_id, ist_date, expires_at, active, config)
        SELECT ${newCouponId()}, ${now}, ${now}, ${code}, 'rep_code', 'Staff discount', ${input.note?.trim() || null}, ${cents(amount)}, ${cents(input.capPct)}, 1, 0, 1, 0, 0, '[]', '[]', ${input.ownerUserId}, ${input.istDate}, ${input.expiresAt}, 1, '{"kind":"rep_code"}'
        WHERE (SELECT cast(coalesce(sum(CASE WHEN kind = 'rep_daily' THEN redemption_count ELSE 1 END), 0) AS integer) FROM coupons WHERE owner_user_id = ${input.ownerUserId} AND ist_date = ${input.istDate} AND kind IN ('rep_daily', 'rep_code')) < ${input.dailyUses}
        RETURNING id`);
      if (rows.length === 0) throw new ValidationError("You have reached today's discount limit");
      return { code, usedToday: used + 1 };
    } catch (e) {
      const msg = String((e as Error)?.message ?? "") + String((e as { cause?: { message?: string } })?.cause?.message ?? "");
      if (attempt < 2 && /UNIQUE constraint failed: coupons\.code/.test(msg)) continue;
      throw e;
    }
  }
}

/** Null when the rep has no coupon today (allowance off, not minted yet, not a rep). */
export async function getTodayRepCoupon(db: Db, deps: CouponDeps, ownerId: string, istDate: string): Promise<RepCouponToday | null> {
  const [row] = await db.select().from(s.coupons)
    .where(and(eq(s.coupons.kind, "rep_daily"), eq(s.coupons.ownerUserId, ownerId), eq(s.coupons.istDate, istDate), eq(s.coupons.active, true))).limit(1);
  if (!row) return null;
  return {
    code: row.code,
    used: await createCouponPricing(db, deps).repUsesToday(ownerId, istDate),
    total: row.maxRedemptions ?? 1,
    capPct: row.capPct != null ? num(row.capPct) : null,
    capAmount: row.capAmount != null ? num(row.capAmount) : null,
  };
}

/**
 * Customer browse list: active, visible, non-staff coupons in window, projected to customer-safe fields. With a user, codes this
 * customer can no longer use (used up, first-order only) are left out so we never suggest a dead code.
 */
export async function listAvailableCoupons(db: Db, deps: CouponDeps, userId?: string | null): Promise<AvailableCoupon[]> {
  const lane = createCouponPricing(db, deps);
  const rows = await db.select().from(s.coupons)
    .where(and(eq(s.coupons.active, true), eq(s.coupons.visible, true), notInArray(s.coupons.kind, ["rep_daily", "rep_code"])));
  const live = rows.filter((c) => !lane.windowError(c) && (c.maxRedemptions == null || c.redemptionCount < c.maxRedemptions));
  const grouped = (await Promise.all(live.map(async (c) => ((await lane.groupAccessError(c, userId)) ? null : c)))).filter((c) => c != null);
  const usable = userId == null ? grouped : (await Promise.all(grouped.map(async (c) => ((await lane.userEligibilityError(c, userId)) ? null : c)))).filter((c) => c != null);
  return usable.map((c) => ({
    code: c.code, name: c.name, description: c.description, kind: c.kind, valuePct: c.valuePct, valueAmount: c.valueAmount, minSubtotal: c.minSubtotal,
    planTypes: c.planTypes, allowedPaymentMethods: c.allowedPaymentMethods, autoApply: c.autoApply, expiresAt: c.expiresAt,
  }));
}

export type CouponWriteValues = Partial<Omit<typeof s.coupons.$inferInsert, "id" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy">>;

const uniqueCode = (e: unknown) => /UNIQUE|constraint/i.test(String((e as Error)?.message ?? e));

/** A coupon from the admin form. The code is unique; a taken one is a refusal, not a server error. The actor is stamped by the caller. */
export async function createCoupon(db: Db, values: CouponWriteValues & { code: string; kind: NonNullable<CouponWriteValues["kind"]>; name: string }, actorId: string | null, deps: Pick<CouponDeps, "audit"> = {}): Promise<D1Coupon> {
  try {
    const [row] = await db.insert(s.coupons).values({ ...values, createdBy: actorId, updatedBy: actorId } as never).returning();
    await deps.audit?.({ entity: "coupons", entityPublicId: row!.id, operation: "create", changes: { code: values.code, kind: values.kind } });
    return row as D1Coupon;
  } catch (e) {
    if (uniqueCode(e)) throw new ValidationError("A coupon with this code already exists");
    throw e;
  }
}

export async function updateCoupon(db: Db, publicId: string, values: CouponWriteValues, actorId: string | null, deps: Pick<CouponDeps, "audit"> = {}): Promise<D1Coupon> {
  try {
    const [row] = await db.update(s.coupons).set({ ...values, updatedBy: actorId, updatedAt: Date.now() } as never).where(eq(s.coupons.id, publicId)).returning();
    if (!row) throw new NotFoundError("Coupon not found");
    await deps.audit?.({ entity: "coupons", entityPublicId: publicId, operation: "update", changes: values as Record<string, unknown> });
    return row as D1Coupon;
  } catch (e) {
    if (uniqueCode(e)) throw new ValidationError("A coupon with this code already exists");
    throw e;
  }
}
