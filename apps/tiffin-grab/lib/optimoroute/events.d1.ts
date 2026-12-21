// D1 sibling of events.ts. OptimoRoute has no webhooks: get_events is its cursor feed of driver-app events for live routes, and the
// OptimoPoller Durable Object alarm calls pollOnce. The cursor and a single-runner lock live in the lease table. Losing the cursor only
// replays events, and applyCompletion leaves rows that are already settled, so a replay changes nothing.
import { inArray } from "drizzle-orm";
import { createLogger } from "@foundry/commons/logger";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { loadDayDeliveries, type DayDeliveryRow } from "@/lib/deliveries/day-deliveries.d1";
import { chunks } from "@/lib/menu/batch.d1";
import { acquireLease, readLeaseValue, renewLease, writeLeaseValue } from "@/lib/runtime/lease.d1";
import { isInstalled } from "@/lib/wire/config-modules.d1";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getCompletionDetails, getEvents, type OptimoCompletionDetail, type OptimoEvent } from "./client";
import { applyCompletion, movedSourceIds } from "./completions.d1";
import { tiffinsMoved, type ApplyResult } from "./completions.pure";
import { getOptimoRouteConfig } from "./config";
import { inWindow, shouldResetTag } from "./events.pure";

const log = createLogger("optimoroute.events");
const TAG_KEY = "optimo:events:tag";
const LOCK_KEY = "optimo:events:lock";
// Workers refuse random values in global scope, and this module loads with the app: the id is made on first use.
const newOwnerId = makePublicId("opt");
let owner: string | undefined;
const ownerId = () => (owner ??= newOwnerId());
const LOCK_MS = 90_000;
const ACTIONABLE = new Set(["success", "failed"]);

export type HandleDeps = {
  loadRows: (publicIds: string[]) => Promise<DayDeliveryRow[]>;
  completionsFor: (optimoIds: string[]) => Promise<Map<string, OptimoCompletionDetail>>;
  moved: (ids: string[]) => Promise<Set<string>>;
  apply: (row: DayDeliveryRow, c: OptimoCompletionDetail | undefined, moved: boolean, actorId: string | null) => Promise<ApplyResult>;
};

export const realDeps = (db: Db): HandleDeps => ({
  loadRows: async (publicIds) => {
    if (publicIds.length === 0) return [];
    const dates = new Set<string>();
    for (const part of chunks(publicIds)) {
      const found = await db.selectDistinct({ date: s.deliveries.deliveryDate }).from(s.deliveries).where(inArray(s.deliveries.publicId, part));
      for (const f of found) dates.add(f.date);
    }
    const wanted = new Set(publicIds);
    const rows: DayDeliveryRow[] = [];
    for (const date of dates) {
      for (const r of await loadDayDeliveries(db, date, "all", ["scheduled", "skipped"], "route")) if (wanted.has(r.delivery.publicId)) rows.push(r);
    }
    return rows;
  },
  completionsFor: getCompletionDetails,
  moved: (ids) => movedSourceIds(db, ids),
  apply: (row, c, moved, actorId) => applyCompletion(db, row, c, moved, actorId),
});

/** Turns a batch of events into delivery changes. Events for orders that aren't ours are ignored. */
export async function handleEvents(events: OptimoEvent[], deps: HandleDeps): Promise<{ applied: number; ignored: number }> {
  const relevant = events.filter((e) => ACTIONABLE.has(e.event) && e.orderNo && e.orderId);
  const rows = await deps.loadRows([...new Set(relevant.map((e) => e.orderNo!))]);
  const byPublicId = new Map(rows.map((r) => [r.delivery.publicId, r]));
  // The driver's last word per order wins; applying an earlier event first would act on a stale row.
  const last = new Map<string, OptimoEvent>();
  for (const e of relevant) if (byPublicId.has(e.orderNo!)) last.set(e.orderNo!, e);
  const ours = [...last.values()];
  let ignored = events.length - ours.length;
  if (ours.length === 0) return { applied: 0, ignored };

  const [completions, movedIds] = await Promise.all([
    deps.completionsFor([...new Set(ours.map((e) => e.orderId!))]),
    deps.moved(rows.map((r) => r.delivery.id)),
  ]);

  let applied = 0;
  for (const e of ours) {
    const row = byPublicId.get(e.orderNo!)!;
    // Prefer the completion record (has the note and end time); fall back to the event's own word.
    const rec = completions.get(e.orderId!);
    const completion = { ...rec, status: rec?.status ?? (e.event as "success" | "failed"), endTime: rec?.endTime ?? { unixTimestamp: e.unixTimestamp } };
    let result: ApplyResult;
    try {
      result = await deps.apply(row, completion, tiffinsMoved(row, movedIds), null);
    } catch (err) {
      // One poison event must not stop the page, or the cursor never advances and it replays forever.
      log.error({ err, orderNo: e.orderNo }, "applying an OptimoRoute event failed");
      ignored += 1;
      continue;
    }
    if (result.kind === "outcome") applied += 1;
    else ignored += 1;
  }
  return { applied, ignored };
}

export async function pollOnce(db: Db): Promise<"off" | "locked" | "outside" | { applied: number; ignored: number }> {
  if (!(await isInstalled("optimoroute"))) return "off";
  // Not released after a poll: the next tick of this process renews its own lease, others wait out the TTL.
  if (!(await acquireLease(LOCK_KEY, ownerId(), LOCK_MS)) && !(await renewLease(LOCK_KEY, ownerId(), LOCK_MS))) return "locked";

  const [{ timezone }, cfg] = await Promise.all([getAppSettings(), getOptimoRouteConfig()]);
  if (!inWindow(Date.now(), timezone, cfg.eventsWindow)) return "outside";

  let tag = (await readLeaseValue(TAG_KEY)) ?? "";
  const total = { applied: 0, ignored: 0 };
  const deps = realDeps(db);
  // 10 pages x 500 events per tick; the next tick drains the rest.
  for (let i = 0; i < 10; i++) {
    let page;
    try {
      page = await getEvents(tag);
    } catch (e) {
      if (tag && shouldResetTag(e)) {
        // A tag OptimoRoute no longer knows: start over. Replays are harmless (see top).
        log.warn({ err: e }, "get_events rejected the stored tag; resetting");
        await writeLeaseValue(TAG_KEY, null);
      }
      throw e;
    }
    const r = await handleEvents(page.events, deps);
    total.applied += r.applied;
    total.ignored += r.ignored;
    tag = page.tag;
    await writeLeaseValue(TAG_KEY, tag);
    if (page.remaining <= 0) break;
  }
  return total;
}
