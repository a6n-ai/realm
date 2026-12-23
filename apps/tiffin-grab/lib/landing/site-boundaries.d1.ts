import { and, between, eq, gt, notInArray, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { localMidnightMs, nextSiteAt } from "@/lib/landing/site-boundaries.pure";

// Same reading as site-boundaries.ts: the window columns directly, and only the coupons the public site can show.
type Col = Parameters<typeof between>[0];
async function queryEdges(db: Db, inWindow: (col: Col) => ReturnType<typeof gt>): Promise<number[]> {
  const within = (a: Col, b: Col) => or(inWindow(a), inWindow(b));
  const [p, c, d] = await Promise.all([
    db.select({ a: s.promotions.startsAt, b: s.promotions.endsAt }).from(s.promotions).where(within(s.promotions.startsAt, s.promotions.endsAt)),
    db
      .select({ a: s.coupons.startsAt, b: s.coupons.expiresAt })
      .from(s.coupons)
      .where(and(eq(s.coupons.active, true), eq(s.coupons.visible, true), notInArray(s.coupons.kind, ["rep_daily", "rep_code"]), within(s.coupons.startsAt, s.coupons.expiresAt))),
    db.select({ a: s.discounts.startsAt, b: s.discounts.endsAt }).from(s.discounts).where(within(s.discounts.startsAt, s.discounts.endsAt)),
  ]);
  return [...p, ...c, ...d].flatMap((r) => [r.a, r.b]).filter((e): e is number => e != null);
}

/** Edges since the previous local midnight: only those can beat the latest midnight, so older rows are never read. */
export function loadWindowEdgesD1(db: Db, nowMs = Date.now(), timezone = "UTC"): Promise<number[]> {
  const from = localMidnightMs(nowMs, timezone) - 24 * 3600_000;
  return queryEdges(db, (col) => between(col, from, nowMs));
}

/** When the public-site check next has work: the earliest of midnight, a future window edge and an owed follow-up. */
export async function computeSiteNextAtD1(db: Db, nowMs: number, timezone: string, followUp: { requestedAt?: number; followedUp?: number }): Promise<number> {
  return nextSiteAt(nowMs, timezone, await queryEdges(db, (col) => gt(col, nowMs)), followUp);
}
