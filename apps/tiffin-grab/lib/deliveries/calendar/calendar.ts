import { and, asc, eq, getTableColumns, inArray, isNotNull, like, sql } from "drizzle-orm";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export type OrderRow = typeof s.orders.$inferSelect;
export type DeliveryRow = typeof s.deliveries.$inferSelect;
export type SwapRow = typeof s.deliveryCategorySwaps.$inferSelect;
export type PickRow = typeof s.deliveryDishPicks.$inferSelect;
export type MoveRow = typeof s.deliveryMoves.$inferSelect;
export type PauseRow = typeof s.subscriptionPauses.$inferSelect;
export type Holiday = { id: string; date: string; name: string };

type Op = { toSQL(): { sql: string; params: unknown[] } };
type D1Like = {
  prepare(q: string): { bind(...v: unknown[]): unknown };
  batch(s: unknown[]): Promise<unknown[]>;
};

/** Another writer changed this order's deliveries between our read and our commit. Nothing was written. */
export class CalendarChangedError extends Error {
  constructor() { super("This order's calendar just changed. Try again."); }
}

const newDeliveryId = makePublicId("dlv");
const newExtraId = makePublicId("dxt");
const newMoveId = makePublicId("dmv");
const newSwapId = makePublicId("dcs");
const newPickId = makePublicId("ddp");
const newActivityId = makePublicId("oac");
const newPauseId = makePublicId("pse");

const BLANK: Record<string, unknown> = Object.fromEntries(
  Object.entries(getTableColumns(s.deliveries)).map(([k, col]) => [k, (col as { hasDefault: boolean; default: unknown }).hasDefault ? (col as { default: unknown }).default ?? null : null]),
);

/**
 * One order's whole calendar (deliveries, extra tiffins, swaps, dish picks, moves, the organization's holidays), loaded under the order
 * lock. D1 has no interactive transaction, so calendar code reads and mutates THIS in-memory copy, which records every write as a
 * statement, and `commit` sends them as ONE atomic batch. Ids are generated here, so an insert's id is known before it is written.
 *
 * Commit is guarded: the batch opens with an assertion on the order's delivery fingerprint (count, max and sum of updated_at as loaded),
 * so if anything changed a delivery after we read it (a lease that expired mid-work, a writer that skipped the lock) the batch aborts
 * and nothing is written. Every writer of `deliveries` must therefore bump `updated_at`.
 */
export class Calendar {
  readonly deliveries = new Map<string, DeliveryRow>();
  readonly extras = new Map<string, string[]>();
  readonly swaps = new Map<string, SwapRow[]>();
  readonly picks = new Map<string, PickRow[]>();
  readonly moves: MoveRow[] = [];
  readonly pauses: PauseRow[] = [];
  private readonly holidays = new Map<string, Holiday>();
  private readonly ops: Op[] = [];
  /** Deliveries whose holiday closure staff wrote off (an activity marker), so they are no longer owed a day. */
  readonly dismissed = new Set<string>();
  /** Dates paused through the day-set pause and never put back: a hold on one is a lapsed pause. */
  readonly lapsedPause = new Set<string>();
  private fp = { n: 0, max: 0, sum: 0 };
  /** Stamped on every activity this calendar writes. */
  source: "whatsapp" | null = null;

  private constructor(readonly db: Db, readonly order: OrderRow, readonly now: number) {}

  get orderId(): string { return this.order.id; }
  get pending(): number { return this.ops.length; }

  static async load(db: Db, orderId: string, now = Date.now()): Promise<Calendar | null> {
    const [order] = await db.select().from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
    if (!order) return null;
    const cal = new Calendar(db, order, now);
    const mine = db.select({ id: s.deliveries.id }).from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
    const [rows, extras, swaps, picks, moves, holidays, pauses, dismissed] = await Promise.all([
      db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId)),
      db.select().from(s.deliveryExtraTiffins).where(inArray(s.deliveryExtraTiffins.deliveryId, mine)),
      db.select().from(s.deliveryCategorySwaps).where(inArray(s.deliveryCategorySwaps.deliveryId, mine)).orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`rowid`),
      db.select().from(s.deliveryDishPicks).where(inArray(s.deliveryDishPicks.deliveryId, mine)).orderBy(asc(s.deliveryDishPicks.createdAt), sql`rowid`),
      db.select().from(s.deliveryMoves).where(eq(s.deliveryMoves.orderId, orderId)).orderBy(asc(s.deliveryMoves.createdAt), sql`rowid`),
      order.organizationId ? db.select().from(s.holidays).where(eq(s.holidays.organizationId, order.organizationId)) : Promise.resolve([]),
      db.select().from(s.subscriptionPauses).where(eq(s.subscriptionPauses.orderId, orderId)).orderBy(asc(s.subscriptionPauses.createdAt), sql`rowid`),
      db.select({ id: s.orderActivities.deliveryId }).from(s.orderActivities)
        .where(and(eq(s.orderActivities.orderId, orderId), eq(s.orderActivities.type, "note"), like(s.orderActivities.note, "Holiday day dismissed:%"))),
    ]);
    for (const d of dismissed) if (d.id) cal.dismissed.add(d.id);
    cal.pauses.push(...pauses);
    for (const log of pauses) {
      const released = new Set(log.releasedDates ?? []);
      for (const d of log.deliveryDates ?? []) if (!released.has(d)) cal.lapsedPause.add(d);
    }
    for (const r of rows) cal.deliveries.set(r.id, r);
    for (const e of extras) cal.extras.set(e.deliveryId!, [...(cal.extras.get(e.deliveryId!) ?? []), e.eatDate]);
    for (const w of swaps) cal.swaps.set(w.deliveryId!, [...(cal.swaps.get(w.deliveryId!) ?? []), w]);
    for (const p of picks) cal.picks.set(p.deliveryId, [...(cal.picks.get(p.deliveryId) ?? []), p]);
    cal.moves.push(...moves);
    for (const h of holidays) cal.holidays.set(h.date, { id: h.id, date: h.date, name: h.name });
    cal.stamp();
    return cal;
  }

  private stamp(): void {
    const all = [...this.deliveries.values()];
    this.fp = { n: all.length, max: all.reduce((m, r) => Math.max(m, r.updatedAt ?? 0), 0), sum: all.reduce((a, r) => a + (r.updatedAt ?? 0), 0) };
  }

  // ---- reads (memory only) ----

  get(id: string): DeliveryRow | undefined { return this.deliveries.get(id); }
  byDate(date: string): DeliveryRow | undefined { return [...this.deliveries.values()].find((r) => r.deliveryDate === date); }
  holiday(date: string): Holiday | null { return this.holidays.get(date) ?? null; }
  /** The organization's holidays on or after `from`, keyed by date. */
  holidaysFrom(from: string): Map<string, Holiday> { return new Map([...this.holidays].filter(([d]) => d >= from)); }
  extraDates(id: string): string[] { return this.extras.get(id) ?? []; }
  swapsOf(id: string): SwapRow[] { return this.swaps.get(id) ?? []; }
  picksOf(id: string): PickRow[] { return this.picks.get(id) ?? []; }
  makeupChildOf(id: string): DeliveryRow | undefined { return [...this.deliveries.values()].find((r) => r.makeupForDeliveryId === id); }
  /** Another row still points at this one (a make-up, a merge target, a holiday extra). */
  pointedAt(id: string): boolean {
    return [...this.deliveries.values()].some((r) => r.makeupForDeliveryId === id || r.mergedIntoDeliveryId === id || r.holidayExtraForDeliveryId === id);
  }
  /** The row's tiffin already left: merged into another trip, replaced by a make-up, or stood in for by a holiday's extra day. */
  movedAway(id: string): boolean {
    const r = this.deliveries.get(id);
    return !!r && (r.mergedIntoDeliveryId != null || [...this.deliveries.values()].some((c) => c.makeupForDeliveryId === id || c.holidayExtraForDeliveryId === id));
  }
  hasMove(id: string): boolean { return this.moves.some((m) => m.fromDeliveryId === id || m.toDeliveryId === id); }
  movesFrom(id: string): MoveRow[] { return this.moves.filter((m) => m.fromDeliveryId === id); }
  /** Moves that landed on `toId` for eating day `toEat`, oldest first. */
  arrivals(toId: string, toEat: string): MoveRow[] { return this.moves.filter((m) => m.toDeliveryId === toId && m.toEatDate === toEat); }
  /** Last scheduled, unmerged delivery date: the tail make-ups append after. */
  tail(): string | null {
    let max: string | null = null;
    for (const r of this.deliveries.values()) if (r.status === "scheduled" && r.mergedIntoDeliveryId == null && (max == null || r.deliveryDate > max)) max = r.deliveryDate;
    return max;
  }

  // ---- writes (memory + a recorded statement) ----

  update(id: string, patch: Partial<DeliveryRow>): DeliveryRow {
    const row = this.deliveries.get(id);
    if (!row) throw new Error(`calendar: no delivery ${id}`);
    const next = { ...patch, updatedAt: this.now };
    Object.assign(row, next);
    this.ops.push(this.db.update(s.deliveries).set(next).where(eq(s.deliveries.id, id)));
    return row;
  }

  insert(values: Partial<DeliveryRow> & Pick<DeliveryRow, "deliveryDate" | "cutoffAt">): DeliveryRow {
    const id = newDeliveryId();
    const full = { ...values, id, orderId: this.orderId, organizationId: values.organizationId ?? this.order.organizationId, createdAt: this.now, updatedAt: this.now };
    this.deliveries.set(id, { ...BLANK, ...full, publicId: id } as DeliveryRow);
    this.ops.push(this.db.insert(s.deliveries).values(full as typeof s.deliveries.$inferInsert));
    return this.deliveries.get(id)!;
  }

  /** Deletes a delivery; its picks go with it (foreign-key cascade). */
  remove(id: string): void {
    this.deliveries.delete(id);
    this.picks.delete(id);
    this.ops.push(this.db.delete(s.deliveries).where(eq(s.deliveries.id, id)));
  }

  setExtras(id: string, eatDates: string[]): void {
    this.extras.set(id, [...eatDates]);
    this.ops.push(this.db.delete(s.deliveryExtraTiffins).where(eq(s.deliveryExtraTiffins.deliveryId, id)));
    if (eatDates.length) {
      this.ops.push(this.db.insert(s.deliveryExtraTiffins).values(eatDates.map((eatDate) => ({ id: newExtraId(), deliveryId: id, eatDate, organizationId: this.order.organizationId, createdAt: this.now }))));
    }
  }

  insertSwaps(toId: string, rows: Omit<SwapRow, "id" | "createdAt" | "deliveryId" | "organizationId">[]): void {
    if (!rows.length) return;
    const made = rows.map((r) => ({ ...r, id: newSwapId(), deliveryId: toId, organizationId: this.order.organizationId, createdAt: this.now }) as SwapRow);
    this.swaps.set(toId, [...this.swapsOf(toId), ...made]);
    this.ops.push(this.db.insert(s.deliveryCategorySwaps).values(made));
  }

  deleteSwaps(deliveryId: string, ids?: string[]): void {
    const gone = new Set(ids ?? this.swapsOf(deliveryId).map((w) => w.id));
    if (!gone.size) return;
    this.swaps.set(deliveryId, this.swapsOf(deliveryId).filter((w) => !gone.has(w.id)));
    this.ops.push(this.db.delete(s.deliveryCategorySwaps).where(and(eq(s.deliveryCategorySwaps.deliveryId, deliveryId), inArray(s.deliveryCategorySwaps.id, [...gone]))));
  }

  insertMove(m: Pick<MoveRow, "fromDeliveryId" | "toDeliveryId" | "fromEatDate" | "toEatDate"> & { organizationId?: string | null }): void {
    const row = { id: newMoveId(), orderId: this.orderId, organizationId: m.organizationId ?? this.order.organizationId, createdAt: this.now, ...m } as MoveRow;
    this.moves.push(row);
    this.ops.push(this.db.insert(s.deliveryMoves).values(row));
  }

  updateMove(id: string, patch: Partial<Pick<MoveRow, "toDeliveryId" | "toEatDate">>): void {
    Object.assign(this.moves.find((m) => m.id === id)!, patch);
    this.ops.push(this.db.update(s.deliveryMoves).set(patch).where(eq(s.deliveryMoves.id, id)));
  }

  deleteMove(id: string): void {
    this.moves.splice(this.moves.findIndex((m) => m.id === id), 1);
    this.ops.push(this.db.delete(s.deliveryMoves).where(eq(s.deliveryMoves.id, id)));
  }

  insertPick(deliveryId: string, p: Pick<PickRow, "dishId" | "quantity" | "organizationId"> & Partial<Pick<PickRow, "copiedQuantity" | "autoQuantity" | "createdBy" | "updatedBy">>): void {
    const row = { autoQuantity: 0, copiedQuantity: null, createdBy: null, updatedBy: null, ...p, id: newPickId(), deliveryId, createdAt: this.now, updatedAt: this.now } as PickRow;
    this.picks.set(deliveryId, [...this.picksOf(deliveryId), row]);
    this.ops.push(this.db.insert(s.deliveryDishPicks).values(row));
  }

  updatePick(id: string, patch: Partial<Pick<PickRow, "quantity" | "autoQuantity" | "copiedQuantity" | "updatedBy">>): void {
    const next = { ...patch, updatedAt: this.now };
    for (const list of this.picks.values()) { const r = list.find((x) => x.id === id); if (r) Object.assign(r, next); }
    this.ops.push(this.db.update(s.deliveryDishPicks).set(next).where(eq(s.deliveryDishPicks.id, id)));
  }

  /** Sets autoQuantity (and the stamp) on every pick of a delivery. */
  resetAuto(deliveryId: string): void {
    if (!this.picksOf(deliveryId).length) return;
    for (const r of this.picksOf(deliveryId)) Object.assign(r, { autoQuantity: 0, updatedAt: this.now });
    this.ops.push(this.db.update(s.deliveryDishPicks).set({ autoQuantity: 0, updatedAt: this.now }).where(eq(s.deliveryDishPicks.deliveryId, deliveryId)));
  }

  deletePicks(deliveryId: string, ids?: string[]): void {
    const gone = new Set(ids ?? this.picksOf(deliveryId).map((p) => p.id));
    if (!gone.size) return;
    this.picks.set(deliveryId, this.picksOf(deliveryId).filter((p) => !gone.has(p.id)));
    this.ops.push(this.db.delete(s.deliveryDishPicks).where(and(eq(s.deliveryDishPicks.deliveryId, deliveryId), inArray(s.deliveryDishPicks.id, [...gone]))));
  }

  activity(a: { deliveryId?: string | null; type: (typeof s.orderActivities.$inferInsert)["type"]; note?: string | null; createdBy?: string | null; fromStatus?: string; toStatus?: string }): void {
    this.ops.push(this.db.insert(s.orderActivities).values({ id: newActivityId(), createdAt: this.now, orderId: this.orderId, organizationId: this.order.organizationId, deliveryId: a.deliveryId ?? null, type: a.type, note: a.note ?? null, createdBy: a.createdBy ?? null, fromStatus: a.fromStatus ?? null, toStatus: a.toStatus ?? null, source: this.source } as typeof s.orderActivities.$inferInsert));
  }

  /**
   * A paused row whose cutoff passed did not go out: it becomes a hold (skipped), with the activity a hold gets (none for a row whose
   * tiffin already left). Route fields stay: a stop still on OptimoRoute is what keeps the hold from being movable early.
   * The plan-level 'paused' order status is retired first (days are paused one by one now).
   */
  /** Adds free tiffins to the order's count (atomic increment) and, for a finished plan, reopens it. */
  addComplimentary(units: number, reopen: boolean): void {
    this.ops.push(this.db.update(s.orders).set({ complimentaryTiffins: sql`${s.orders.complimentaryTiffins} + ${units}`, ...(reopen ? { status: "active" as const } : {}) }).where(eq(s.orders.id, this.orderId)));
    this.order.complimentaryTiffins += units;
    if (reopen) this.order.status = "active";
  }

  /** One pause-log row. Day-set pauses are closed on insert (resumedAt set), so the one-open-pause index never trips. */
  insertPause(values: Pick<PauseRow, "fromDate" | "untilDate" | "deliveryDates" | "releasedDates" | "resumedAt" | "createdBy">): PauseRow {
    const row = { id: newPauseId(), isIndefinite: false, resumedBy: null, createdAt: this.now, organizationId: this.order.organizationId, ...values, orderId: this.orderId } as PauseRow;
    this.pauses.push(row);
    for (const d of row.deliveryDates ?? []) if (!(row.releasedDates ?? []).includes(d)) this.lapsedPause.add(d);
    this.ops.push(this.db.insert(s.subscriptionPauses).values({ ...row, orderId: this.orderId } as typeof s.subscriptionPauses.$inferInsert));
    return row;
  }

  updatePause(id: string, patch: Partial<Pick<PauseRow, "deliveryDates" | "releasedDates" | "resumedAt">>): void {
    const row = this.pauses.find((p) => p.id === id);
    if (row) Object.assign(row, patch);
    this.ops.push(this.db.update(s.subscriptionPauses).set(patch).where(eq(s.subscriptionPauses.id, id)));
  }

  /** Marks every scheduled/paused row (make-ups included) cancelled; terminal. Returns the stops OptimoRoute may still hold, for the caller to remove after the commit. */
  cancelDeliveries(): { publicId: string; routeSyncedAt: number | null }[] {
    const hit = [...this.deliveries.values()].filter((r) => r.status === "scheduled" || r.status === "paused");
    for (const r of hit) this.update(r.id, { status: "cancelled" });
    return hit.map((r) => ({ publicId: r.publicId, routeSyncedAt: r.routeSyncedAt }));
  }

  /** Any other statement that must ride this commit, e.g. the customer notice about what this commit changes. */
  also(q: Op): void { this.ops.push(q); }

  /** The checkout's held dish picks are on the deliveries now. */
  clearDraftPicks(): void {
    this.order.draftDishPicks = null;
    this.ops.push(this.db.update(s.orders).set({ draftDishPicks: null }).where(eq(s.orders.id, this.orderId)));
  }

  /** Closes an active plan whose every delivery is done. The caller holds the order lock (orders are not in the commit fingerprint). */
  completePlan(): void {
    this.order.status = "completed";
    this.ops.push(this.db.update(s.orders).set({ status: "completed" }).where(and(eq(s.orders.id, this.orderId), eq(s.orders.status, "active"))));
    this.activity({ type: "status_change", fromStatus: "active", toStatus: "completed", note: "Plan over: every delivery is done" });
  }

  lapsePaused(now = this.now): number {
    if (this.order.status === "paused") {
      this.order.status = "active";
      this.ops.push(this.db.update(s.orders).set({ status: "active" }).where(and(eq(s.orders.id, this.orderId), eq(s.orders.status, "paused"))));
      this.activity({ type: "status_change", fromStatus: "paused", toStatus: "active", note: "The plan-level pause was retired; days are paused one by one now" });
    }
    const lapsed = [...this.deliveries.values()].filter((r) => r.status === "paused" && r.holidayId == null && isCutoffPassed(r.cutoffAt, now));
    const held = lapsed.filter((r) => !this.movedAway(r.id));
    for (const r of lapsed) this.update(r.id, { status: "skipped" });
    for (const r of held) this.activity({ deliveryId: r.id, type: "skipped", note: `Pause reached cutoff on ${r.deliveryDate}` });
    return lapsed.length;
  }

  /** One atomic batch. `still` is the lock's lease check: a lost lease aborts before anything is sent. */
  async commit(still?: () => Promise<boolean>): Promise<void> {
    if (!this.ops.length) return;
    if (still && !(await still())) throw new CalendarChangedError();
    const d1 = (this.db as unknown as { $client: D1Like }).$client;
    const stmts = [
      d1.prepare(`SELECT CASE WHEN (SELECT count(*) = ?2 AND coalesce(max(updated_at), 0) = ?3 AND coalesce(sum(updated_at), 0) = ?4 FROM deliveries WHERE order_id = ?1) THEN 1 ELSE abs(-9223372036854775808) END`) // SQLite raises "integer overflow" for abs(min int): aborts the whole batch on purpose
        .bind(this.orderId, this.fp.n, this.fp.max, this.fp.sum),
      ...this.ops.map((q) => { const { sql: text, params } = q.toSQL(); return d1.prepare(text).bind(...params); }),
    ];
    try {
      await d1.batch(stmts);
    } catch (e) {
      if (/overflow/i.test(String((e as Error)?.message ?? e)) || /overflow/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ""))) throw new CalendarChangedError();
      throw e;
    }
    this.ops.length = 0;
    this.stamp();
  }

  /** Plain, sorted view of the in-memory state: tests reload from D1 and compare to prove memory mirrors what was written. */
  snapshot() {
    const clean = <T extends object>(r: T): T => Object.fromEntries(Object.entries(r).filter(([k, v]) => v != null && k !== "publicId")) as T;
    const by = <T extends object>(list: T[], key: (t: T) => string) => list.map(clean).sort((a, b) => key(a).localeCompare(key(b)));
    return {
      deliveries: by([...this.deliveries.values()], (r) => r.id),
      extras: by([...this.extras.entries()].flatMap(([id, ds]) => ds.map((d) => ({ id, d }))), (e) => `${e.id}${e.d}`),
      swaps: by([...this.swaps.values()].flat(), (r) => r.id),
      picks: by([...this.picks.values()].flat(), (r) => r.id),
      moves: by(this.moves, (r) => r.id),
    };
  }
}
