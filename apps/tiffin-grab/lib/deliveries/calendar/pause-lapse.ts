import { NotFoundError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { makePublicId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { dateCounts } from "@/lib/deliveries/schedule/coverage";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { Calendar } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { customerPaused } from "./pause";
import { moveLapsedPausesToEnd, type MoveToEndResult } from "./pause-move";
import { isLapsedPause } from "./reschedule";

const log = createLogger("pause-days");
const newActivityId = makePublicId("oac");

type Lapsed = { lapsed: number } & Pick<MoveToEndResult, "oldStops" | "refreshIds">;

/**
 * A paused day whose cutoff has passed did not go out. It becomes a hold (never put back on the schedule). Safe to call from a read: it
 * takes the order's lock and converts each row once. With the plan's switch on, the new holds then go straight to the end of the plan,
 * each its own commit after this one.
 */
export async function lapseElapsedPauses(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<Lapsed> {
  const { n, auto } = await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) return { n: 0, auto: false };
    const n = cal.lapsePaused(now); // also retires the legacy plan-level 'paused' status
    await cal.commit(still);
    return { n, auto: cal.order.autoMovePaused };
  });
  if (n > 0 && auto) return { lapsed: n, ...(await moveLapsedPausesToEnd(db, orderId, deps, now)) };
  return { lapsed: n, oldStops: [], refreshIds: [] };
}

/** For reads: a failed conversion is logged and the next read retries; the page renders the rows as they are. */
export async function lapseElapsedPausesSafe(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<Lapsed> {
  try {
    return await lapseElapsedPauses(db, orderId, deps, now);
  } catch (err) {
    log.error({ err, orderId }, "lapse elapsed pauses failed");
    return { lapsed: 0, oldStops: [], refreshIds: [] };
  }
}

/**
 * Every order with a paused day past its cutoff, whatever the order's status, plus every order still marked paused (retired to active). One
 * order failing is logged and skipped so the rest still convert.
 */
export async function lapseAllElapsedPauses(db: Db, deps: CalendarDeps, now = Date.now()): Promise<{ checked: number; lapsed: number; failed: number; oldStops: SyncedStop[]; refreshIds: string[] }> {
  const stranded = await db.all<{ id: string }>(sql`SELECT DISTINCT o.id FROM orders o LEFT JOIN deliveries d ON d.order_id = o.id AND d.status = 'paused' AND d.holiday_id IS NULL AND d.cutoff_at <= ${now} WHERE o.status = 'paused' OR d.id IS NOT NULL`);
  const out = { checked: stranded.length, lapsed: 0, failed: 0, oldStops: [] as SyncedStop[], refreshIds: [] as string[] };
  for (const o of stranded) {
    try {
      const r = await lapseElapsedPauses(db, o.id, deps, now);
      out.lapsed += r.lapsed;
      out.oldStops.push(...r.oldStops);
      out.refreshIds.push(...r.refreshIds);
    } catch (err) {
      out.failed++;
      log.error({ err, orderId: o.id }, "lapse elapsed pauses failed");
    }
  }
  // Holds that lapsed before the switch went on, or that found no free day last time, get another go.
  const switchedOn = await db.all<{ id: string }>(sql`SELECT id FROM orders WHERE auto_move_paused = 1 AND status = 'active'`);
  for (const o of switchedOn) {
    const r = await moveLapsedPausesToEnd(db, o.id, deps, now);
    out.oldStops.push(...r.oldStops);
    out.refreshIds.push(...r.refreshIds);
  }
  return out;
}

export type PauseDay = { date: string; paused: boolean; /** Paused and past its cutoff: Move only, never Resume. */ lapsed?: true };

/**
 * What the pause drawer can offer: upcoming days (make-ups and days carrying a moved tiffin included) that are still pausable or still
 * resumable, plus paused days past their cutoff whose tiffin has not been moved yet. One day per eating day, not per trip.
 */
export async function listPauseDays(db: Db, orderId: string, now = Date.now()): Promise<PauseDay[]> {
  const cal = await Calendar.load(db, orderId, now);
  if (!cal) return [];
  const open = (r: { cutoffAt: number }) => !isCutoffPassed(r.cutoffAt, now);
  const rows = [...cal.deliveries.values()]
    .filter((r) => !cal.movedAway(r.id) && (((r.status === "scheduled" || customerPaused(r)) && open(r)) || (customerPaused(r) && !open(r)) || (r.status === "skipped" && r.holidayId == null)))
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  const seen = new Set<string>();
  return rows.flatMap((r): PauseDay[] => {
    const state: Omit<PauseDay, "date"> | null =
      r.status === "skipped" ? (isLapsedPause(r, cal.lapsedPause) ? { paused: true, lapsed: true } : null)
      : !open(r) ? { paused: true, lapsed: true }
      : { paused: r.status === "paused" };
    if (!state) return [];
    return [...dateCounts(r, cal.extraDates(r.id)).keys()].filter((date) => !seen.has(date) && seen.add(date)).map((date) => ({ date, ...state }));
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Never puts a paused day back on the route (that would undo the hold). A paused day past its cutoff becomes a hold. Then the old range-pause
 * leftovers: an elapsed open window is closed, and an order those pauses flipped to "paused" goes back to active.
 */
export async function autoResumeIfElapsed(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<Lapsed> {
  const lapsed = await lapseElapsedPausesSafe(db, orderId, deps, now);
  await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) return;
    const today = appTodayIso((await deps.settings(cal.order)).timezone, now);
    for (const p of cal.pauses) if (p.resumedAt == null && !p.isIndefinite && p.untilDate < today) cal.updatePause(p.id, { resumedAt: new Date(now) });
    cal.lapsePaused(now); // retires the legacy plan-level 'paused' status
    await cal.commit(still);
  });
  return lapsed;
}

/** The cutoff hour every open day of the plan has, or null when a cutoff change makes them differ. */
export async function sharedCutoffHour(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<number | null> {
  const cal = await Calendar.load(db, orderId, now);
  if (!cal) return null;
  const { timezone } = await deps.settings(cal.order);
  const rows = [...cal.deliveries.values()].filter((r) => (r.status === "scheduled" || r.status === "paused") && !isCutoffPassed(r.cutoffAt, now));
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", hourCycle: "h23" });
  const hours = new Set(rows.map((r) => Number(clock.format(r.cutoffAt))));
  return hours.size === 1 ? [...hours][0]! : null;
}

/** Flip the switch; turning it on also moves any paused day already past its cutoff. The activity says who flipped it. */
export async function setAutoMovePaused(db: Db, orderId: string, on: boolean, actorId: string | null, deps: CalendarDeps, now = Date.now()): Promise<{ on: boolean; moved: number; oldStops: SyncedStop[]; refreshIds: string[] }> {
  const d1 = (db as unknown as { $client: { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<unknown[]> } }).$client;
  const [found] = await db.all<{ id: string }>(sql`SELECT id FROM orders WHERE id = ${orderId}`);
  if (!found) throw new NotFoundError("Subscription not found");
  await d1.batch([
    d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, type, note, created_by, organization_id) SELECT ?1, ?2, id, 'note', ?3, ?4, organization_id FROM orders WHERE id = ?5`)
      .bind(newActivityId(), now, `Paused days go to the end of the plan: ${on ? "on" : "off"}`, actorId, orderId),
    d1.prepare(`UPDATE orders SET auto_move_paused = ?1 WHERE id = ?2`).bind(on ? 1 : 0, orderId),
  ]);
  const r = on ? await moveLapsedPausesToEnd(db, orderId, deps, now) : { moved: 0, oldStops: [], refreshIds: [] };
  return { on, ...r };
}
