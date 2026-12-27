// Pause, resume and move for an explicit caller, so the website (its session) and chat (the linked customer) obey one set of rules:
// access check, payment-review lock, the calendar change, then the route stops. The caller is the acting user.
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { refreshStopBestEffort, removeStopsBestEffort, restoreStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { assertCanManageDelivery, assertCanManageOrder, assertOrderUnlocked, type Caller } from "@/lib/orders/access.d1";
import type { CalendarDeps } from "./calendar/deps";
import { pauseDays, releasePausedDaysDetailed, type PauseOutcome, type ReclosedDay } from "./calendar/pause";
import { rescheduleDelivery } from "./calendar/reschedule";

export type { PauseOutcome };
export type Change = { caller: Caller; deps: CalendarDeps; now?: number };

async function mayChangeOrder(db: Db, c: Change, orderId: string) {
  await assertCanManageOrder(db, orderId, c.caller);
  await assertOrderUnlocked(db, orderId, c.caller.staff);
}

async function refreshStops(db: Db, deps: CalendarDeps, ids: string[]): Promise<void> {
  for (const id of ids) await refreshStopBestEffort(db, deps, id);
}

export async function pauseDaysFor(db: Db, c: Change, orderId: string, dates: string[]): Promise<PauseOutcome> {
  await mayChangeOrder(db, c, orderId);
  const { oldStops, refreshIds, ...outcome } = await pauseDays(db, orderId, dates, c.caller.userId, c.deps, c.now);
  await removeStopsBestEffort(db, oldStops);
  await refreshStops(db, c.deps, refreshIds);
  return outcome;
}

export async function resumeDaysFor(db: Db, c: Change, orderId: string, dates: string[] | "all"): Promise<{ resumed: string[]; reclosed: ReclosedDay[] }> {
  await mayChangeOrder(db, c, orderId);
  const { oldStops, resumed, reclosed, restoreDates, refreshIds } = await releasePausedDaysDetailed(db, orderId, dates, c.caller.userId, c.deps, c.now);
  await removeStopsBestEffort(db, oldStops);
  await restoreStopsBestEffort(db, c.deps, orderId, restoreDates, c.caller.userId);
  await refreshStops(db, c.deps, refreshIds);
  return { resumed, reclosed };
}

export async function moveTiffinFor(
  db: Db,
  c: Change,
  deliveryId: string,
  toDate: string,
  o: { from?: string | null; count?: number; note?: (carriedOn: string) => string } = {},
): Promise<{ merged: boolean; carriedOn: string }> {
  await assertCanManageDelivery(db, deliveryId, c.caller);
  const [row] = await db.select({ orderId: s.deliveries.orderId }).from(s.deliveries).where(eq(s.deliveries.id, deliveryId)).limit(1);
  // Staff who see every client pass the access check for any id: a missing one is left to the move to refuse.
  if (row) await assertOrderUnlocked(db, row.orderId, c.caller.staff);
  const { oldStop, merged, carriedOn, refreshIds } = await rescheduleDelivery(db, deliveryId, toDate, c.caller.userId, c.deps, {
    sourceEatDate: o.from, count: o.count, note: o.note, now: c.now,
  });
  if (oldStop) await removeStopsBestEffort(db, [oldStop]);
  await refreshStops(db, c.deps, refreshIds);
  return { merged, carriedOn };
}
