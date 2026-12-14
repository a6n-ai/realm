import { tzOffsetMinutes, zonedDateIso } from "@foundry/commons";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DiscountPolicy } from "@/db/schema/types";
import { STAFF_ROLES } from "@/lib/roles";
import { mintRepDaily } from "./coupons.service.d1";
import { repAllowanceFor } from "./rep-allowance-for";

// Epoch-ms of the END of `date` (exclusive) in `tz` = 00:00 of the next day there, DST honoured.
function endOfZonedDayMs(date: string, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y!, m! - 1, d! + 1, 0, 0, 0);
  return wall - tzOffsetMinutes(tz, wall) * 60000;
}

export interface MintSummary { istDate: string; minted: number; skipped: number }

/** Outside things: the allowance zone (the app-settings timezone) and the discount policy. */
export type MintDeps = { timezone: () => Promise<string>; discountPolicy: () => Promise<DiscountPolicy> };

/**
 * Mints one idempotent rep_daily coupon per active staff member, with the effective ceilings (per-rep override ?? default) snapshotted at
 * mint. Each mint is one INSERT ... ON CONFLICT DO NOTHING, so a re-run or a crash halfway only fills the gaps.
 */
export async function mintRepCoupons(db: Db, deps: MintDeps, now: number = Date.now()): Promise<MintSummary> {
  const tz = await deps.timezone();
  const istDate = zonedDateIso(now, tz);
  const policy = await deps.discountPolicy();
  if (!policy.repDaily.enabled) return { istDate, minted: 0, skipped: 0 };

  const expiresAt = endOfZonedDayMs(istDate, tz);
  const reps = await db.select({ id: s.users.id }).from(s.users)
    .where(and(inArray(s.users.role, STAFF_ROLES), eq(s.users.isSystem, false), eq(s.users.status, "active")));

  let minted = 0;
  let skipped = 0;
  for (const rep of reps) {
    const allowance = repAllowanceFor(policy, rep.id);
    if (!allowance) {
      skipped += 1;
      continue;
    }
    const { capPct, capAmount, dailyUses } = allowance;
    if (await mintRepDaily(db, { ownerUserId: rep.id, ownerPublicId: rep.id, istDate, capPct, capAmount, dailyUses, expiresAt }, now)) minted += 1;
    else skipped += 1; // already minted today (idempotent re-run/redeploy)
  }
  return { istDate, minted, skipped };
}
