export { lastBoundary, nextLocalMidnightMs, nextSiteAt } from "@/lib/landing/site-boundaries.pure";
import { and, between, eq, gt, notInArray, or } from "drizzle-orm";
import { db } from "@/db/client";
import { coupons, discounts, promotions } from "@/db/schema";
import { localMidnightMs, nextSiteAt } from "@/lib/landing/site-boundaries.pure";

// Live-only service lists drop a window the moment it ends, which is exactly the edge we need, so read
// the window columns directly. Coupons follow couponsService.listAvailable: staff and hidden codes never
// show on the public site, so their windows are not boundaries. One query for both directions so the
// filters cannot drift; `inWindow` picks which edges to look at.
type Col = Parameters<typeof between>[0];
async function queryEdges(inWindow: (col: Col) => ReturnType<typeof gt>): Promise<number[]> {
  const within = (a: Col, b: Col) => or(inWindow(a), inWindow(b));
  const [p, c, d] = await Promise.all([
    db.select({ a: promotions.startsAt, b: promotions.endsAt }).from(promotions).where(within(promotions.startsAt, promotions.endsAt)),
    db
      .select({ a: coupons.startsAt, b: coupons.expiresAt })
      .from(coupons)
      .where(and(eq(coupons.active, true), eq(coupons.visible, true), notInArray(coupons.kind, ["rep_daily", "rep_code"]), within(coupons.startsAt, coupons.expiresAt))),
    db.select({ a: discounts.startsAt, b: discounts.endsAt }).from(discounts).where(within(discounts.startsAt, discounts.endsAt)),
  ]);
  return [...p, ...c, ...d].flatMap((r) => [r.a, r.b]).filter((e): e is number => e != null);
}

/** Edges since the previous local midnight: only those can beat the latest midnight, so older rows are never read. */
export function loadWindowEdges(nowMs = Date.now(), timezone = "UTC"): Promise<number[]> {
  const from = localMidnightMs(nowMs, timezone) - 24 * 3600_000;
  return queryEdges((col) => between(col, from, nowMs));
}

/** When the public-site check next has work: the earliest of midnight, a future window edge and an owed follow-up. */
export async function computeSiteNextAt(nowMs: number, timezone: string, followUp: { requestedAt?: number; followedUp?: number }): Promise<number> {
  return nextSiteAt(nowMs, timezone, await queryEdges((col) => gt(col, nowMs)), followUp);
}
