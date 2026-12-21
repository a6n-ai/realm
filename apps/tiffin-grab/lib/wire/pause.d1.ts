// Pausing and resuming days as the app calls them. Every call checks that the caller may manage the order (its customer, or staff of its
// client) and that a payment review is not holding the plan; the acting user is the session. The PG versions took the actor as the last
// argument: that slot is kept and ignored.
import { db } from "@/db/d1/client";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import * as pause from "@/lib/deliveries/calendar/pause";
import * as lapse from "@/lib/deliveries/calendar/pause-lapse";
import { autoMovePausedOn as autoMovePausedOnD1 } from "@/lib/deliveries/pause-auto-move.d1";
import { refreshStopBestEffort, removeStopsBestEffort, restoreStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { getSession } from "@/lib/auth/session.d1";
import { assertCanManageOrder, assertOrderUnlocked } from "./order-access.d1";

type Unused = unknown;
const deps = () => d1CalendarDeps(db);
const actor = async () => (await getSession())?.user?.id ?? null;

async function refreshStops(ids: string[]): Promise<void> {
  for (const id of ids) await refreshStopBestEffort(db, deps(), id);
}

async function mayChange(orderId: string) {
  await assertCanManageOrder(orderId);
  await assertOrderUnlocked(orderId);
}

export async function pauseDays(orderId: string, dates: string[], _actorId?: Unused): Promise<{ paused: string[]; skipped: string[] }> {
  await mayChange(orderId);
  const { oldStops, ...result } = await pause.pauseDays(db, orderId, dates, await actor(), deps());
  await removeStopsBestEffort(db, oldStops);
  return result;
}

export async function releasePausedDaysDetailed(orderId: string, dates: string[] | "all", _actorId?: Unused): Promise<{ resumed: string[]; reclosed: pause.ReclosedDay[] }> {
  await mayChange(orderId);
  const who = await actor();
  const { oldStops, resumed, reclosed, restoreDates, refreshIds } = await pause.releasePausedDaysDetailed(db, orderId, dates, who, deps());
  await removeStopsBestEffort(db, oldStops);
  await restoreStopsBestEffort(db, deps(), orderId, restoreDates, who);
  await refreshStops(refreshIds);
  return { resumed, reclosed };
}

export async function setAutoMovePaused(orderId: string, on: boolean, _actorId?: Unused) {
  await mayChange(orderId);
  const { oldStops, refreshIds, ...result } = await lapse.setAutoMovePaused(db, orderId, on, await actor(), deps());
  await removeStopsBestEffort(db, oldStops);
  await refreshStops(refreshIds);
  return result;
}

export async function listPauseDays(orderId: string) {
  await assertCanManageOrder(orderId);
  return lapse.listPauseDays(db, orderId);
}

export async function sharedCutoffHour(orderId: string) {
  await assertCanManageOrder(orderId);
  return lapse.sharedCutoffHour(db, orderId, deps());
}

export async function autoMovePausedOn(orderId: string) {
  await assertCanManageOrder(orderId);
  return autoMovePausedOnD1(db, orderId);
}

/** Cron and internal callers: no session, no access check. Never export these to a request handler. */
export const system = {
  async lapseElapsedPauses(orderId: string) {
    const r = await lapse.lapseElapsedPauses(db, orderId, deps());
    return r;
  },
  async lapseAllElapsedPauses() {
    const { oldStops, refreshIds, ...result } = await lapse.lapseAllElapsedPauses(db, deps());
    await removeStopsBestEffort(db, oldStops);
    await refreshStops(refreshIds);
    return result;
  },
};
export type { PauseDay } from "@/lib/deliveries/calendar/pause-lapse";
export type { ReclosedDay } from "@/lib/deliveries/calendar/pause";
