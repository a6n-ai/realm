import { ValidationError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";

async function saveAppPatch(
  db: Db,
  patch: Partial<typeof s.app.$inferInsert>,
  actorId: string | null,
): Promise<void> {
  const now = Date.now();
  const [row] = await db.select({ id: s.app.id }).from(s.app).limit(1);
  if (row) {
    await db
      .update(s.app)
      .set({ ...patch, updatedAt: now, updatedBy: actorId } as never)
      .where(eq(s.app.id, row.id));
  } else {
    await db
      .insert(s.app)
      .values({ ...APP_DEFAULTS, ...patch, createdBy: actorId, updatedBy: actorId } as never);
  }
}

/** NULL = unlimited. */
export async function getMaxWalletBalance(db: Db): Promise<number | null> {
  const [row] = await db.select({ v: s.app.maxWalletBalance }).from(s.app).limit(1);
  return row?.v ?? null;
}

export async function setMaxWalletBalance(
  db: Db,
  cap: number | null,
  actorId: string | null = null,
): Promise<void> {
  await saveAppPatch(db, { maxWalletBalance: cap }, actorId);
}

/** Ceiling on the share of the customer's coin balance one order may spend. NULL = unlimited. */
export async function getMaxCoinRedeemPctOfBalance(db: Db): Promise<number | null> {
  const [row] = await db.select({ v: s.app.maxCoinRedeemPctOfBalance }).from(s.app).limit(1);
  return row?.v ?? null;
}

export async function setMaxCoinRedeemPctOfBalance(
  db: Db,
  pct: number | null,
  actorId: string | null = null,
): Promise<void> {
  await saveAppPatch(db, { maxCoinRedeemPctOfBalance: pct }, actorId);
}

export async function getMaxCoinPctOfSubtotal(db: Db): Promise<number | null> {
  const [row] = await db.select({ v: s.app.maxCoinPctOfSubtotal }).from(s.app).limit(1);
  return row?.v ?? null;
}

export async function setMaxCoinPctOfSubtotal(
  db: Db,
  pct: number | null,
  actorId: string | null = null,
): Promise<void> {
  if (pct != null && (!Number.isInteger(pct) || pct < 0 || pct > 100)) {
    throw new ValidationError("Coin limit must be a whole percent between 0 and 100");
  }
  await saveAppPatch(db, { maxCoinPctOfSubtotal: pct }, actorId);
}

/** Percent (up to 2 decimals) of a paid order's pre-tax amount earned back as coins. 0 = off. */
export async function getCoinEarnPct(db: Db): Promise<number> {
  const [row] = await db.select({ v: s.app.coinEarnPct }).from(s.app).limit(1);
  return row?.v ?? 0;
}

export async function setCoinEarnPct(
  db: Db,
  pct: number,
  actorId: string | null = null,
): Promise<void> {
  if (!Number.isFinite(pct) || pct < 0 || pct > 100 || Math.abs(pct * 100 - Math.round(pct * 100)) > 1e-6) {
    throw new ValidationError("Earn rate must be a percent between 0 and 100 with at most 2 decimals");
  }
  await saveAppPatch(db, { coinEarnPct: pct }, actorId);
}
