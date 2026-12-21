// D1 sibling of push.ts: same planning, same payloads, same activity log. The database comes in as an argument; ids are text and the
// acting user is the session's string id. The one calendar dependency is the trip-notes menu lookup.
import { ValidationError } from "@foundry/commons";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { loadDayDeliveries } from "@/lib/deliveries/day-deliveries.d1";
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { createOrder, deleteOrder, getRoutes, searchOrdersForDate, withConcurrency } from "./client";
import { getOptimoRouteConfig, looksUpstairs, stopDuration } from "./config";
import { normalisePhone, type DeliveryActivity, type PlannedOrder, type PushOutcome, type PushPreview, type PushResult, type RemoveResult } from "./push.pure";
import { stopNotes } from "./trip-notes.pure";
import { loadTripDetailsD1 } from "./trip-notes.d1";

export { normalisePhone } from "./push.pure";

/** One OptimoRoute order per delivery, built from the day's scheduled rows so a week with no released menu still produces a full route. */
export async function buildPlannedOrders(db: Db, deps: CalendarDeps, date: string): Promise<PlannedOrder[]> {
  const [rows, cfg] = await Promise.all([loadDayDeliveries(db, date, "all"), getOptimoRouteConfig()]);
  const trips = await loadTripDetailsD1(db, deps, rows);

  return rows.map((row) => {
    const address = effectiveAddress(row.delivery, row.order);
    const note = row.driverNote ?? "";
    const trip = trips.get(row.delivery.id)!;
    const unit = address.addressUnit?.trim() || null;
    const notes = stopNotes(unit, note, trip);
    const durationMins = stopDuration(cfg.duration, { city: address.city, upstairs: looksUpstairs(note), extraTiffins: trip.extraTiffins });
    const phone = normalisePhone(row.customerPhone);
    const plan = `${row.planName} · ${row.mealSizeName}`;
    const fullAddress = `${address.addressLine}, ${address.city} ${address.postalCode}`;

    return {
      orderNo: row.delivery.publicId,
      customerName: address.fullName,
      address: fullAddress,
      city: address.city,
      postalCode: address.postalCode,
      durationMins,
      notes,
      tiffinUnits: trip.units,
      coveredDates: trip.covered,
      coverage: trip.coverage,
      phone: phone || null,
      plan,
      payload: {
        // MERGE, not SYNC: SYNC replaces every field, which would blank anything a dispatcher set by hand (driver, time window).
        operation: "MERGE" as const,
        orderNo: row.delivery.publicId,
        date,
        type: "D" as const,
        duration: durationMins,
        notes,
        ...(phone ? { phone } : {}),
        // The unit stays out of `address` so geocoding matches the building; the name the driver sees carries it ("5-123 Main St").
        location: { address: fullAddress, locationName: unit ? `${unit}-${fullAddress}` : fullAddress },
        // The Route Maker sheet's mapping: drivers read these fields in the app, and completions matching reads 1, 2 and 4.
        customField1: phone,
        customField2: address.fullName,
        customField4: plan,
        ...(trip.coverage ? { customField3: trip.coverage } : {}),
        // Always sent: MERGE keeps an omitted field, so a cleared drop-off would linger.
        customField5: row.dropOff ?? "",
        ...(cfg.sendLoad ? { load1: trip.units } : {}),
      },
    };
  });
}

/** Legacy Apps Script stops are numbered by customer name ("43 <name>"); strips the number and escapes LIKE wildcards. */
function extractNameFromOrderNo(orderNo: string): string | null {
  const name = orderNo.replace(/^\s*\d+\s*/, "").trim();
  if (name.length < 3) return null;
  return name.replace(/[%_\\]/g, (c) => `\\${c}`);
}

/** Display-only: does a foreign stop's name match a real customer? Never changes what is pushed or removed. */
async function findPossibleMatch(db: Db, orderNo: string): Promise<{ name: string; publicId: string; hasActiveOrder: boolean } | null> {
  const name = extractNameFromOrderNo(orderNo);
  if (!name) return null;
  const rows = await db
    .select({ publicId: s.users.publicId, name: s.users.name, orderStatus: s.orders.status })
    .from(s.users)
    .leftJoin(s.orders, eq(s.orders.userId, s.users.id))
    .where(and(eq(s.users.role, "user"), sql`${s.users.name} like ${name} escape '\\'`))
    .limit(10);
  const matched = rows.find((r) => r.name);
  if (!matched) return null;
  return { name: matched.name!, publicId: matched.publicId, hasActiveOrder: rows.some((r) => r.orderStatus === "active") };
}

export async function previewPush(db: Db, deps: CalendarDeps, date: string): Promise<PushPreview> {
  const [orders, routes] = await Promise.all([buildPlannedOrders(db, deps, date), getRoutes(date)]);

  const theirs = new Map<string, { driver: string | null; address: string | null }>();
  for (const route of routes) {
    const driver = route.driverName ?? route.driverSerial ?? null;
    for (const stop of route.stops ?? []) {
      const orderNo = stop.orderNo?.trim();
      if (!orderNo || orderNo === "-") continue;
      theirs.set(orderNo, { driver, address: stop.address ?? null });
    }
  }

  const ours = new Set(orders.map((o) => o.orderNo));
  const create = orders.filter((o) => !theirs.has(o.orderNo));
  const update = orders.filter((o) => theirs.has(o.orderNo));

  const orphanNos = [...theirs.keys()].filter((orderNo) => !ours.has(orderNo));
  // The OptimoRoute account is shared with another business: a stop is ours only when it names a delivery in our database.
  const known = orphanNos.length === 0 ? [] : await selectKnown(db, orphanNos);
  const knownIds = new Set(known);

  const remove = await Promise.all(
    orphanNos.map(async (orderNo) => {
      const own = knownIds.has(orderNo);
      return { orderNo, ...theirs.get(orderNo)!, ours: own, hint: own ? null : await findPossibleMatch(db, orderNo) };
    }),
  );

  return { date, create, update, remove, unchangedCount: update.length };
}

/** D1 binds at most 100 values a statement, so long lists go in slices. */
async function selectKnown(db: Db, publicIds: string[]): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < publicIds.length; i += 90) {
    const rows = await db.select({ publicId: s.deliveries.publicId }).from(s.deliveries).where(inArray(s.deliveries.publicId, publicIds.slice(i, i + 90)));
    out.push(...rows.map((r) => r.publicId));
  }
  return out;
}

/**
 * Idempotent MERGE upsert: a half-failed push is fixed by pushing again. Never deletes: stale stops are only counted, since removal
 * takes a stop off a driver's route.
 */
export async function pushDay(db: Db, deps: CalendarDeps, date: string, actorId: string | null = null, onlyOrderNos?: string[]): Promise<PushResult> {
  const preview = await previewPush(db, deps, date);
  const only = onlyOrderNos ? new Set(onlyOrderNos) : null;
  const targets = [...preview.create, ...preview.update].filter((o) => !only || only.has(o.orderNo));

  const outcomes = await withConcurrency(targets, async (order): Promise<PushOutcome> => {
    try {
      await createOrder(order.payload);
      return { orderNo: order.orderNo, customerName: order.customerName, ok: true, message: "Sent" };
    } catch (e) {
      return { orderNo: order.orderNo, customerName: order.customerName, ok: false, message: e instanceof Error ? e.message : "Unknown error" };
    }
  });

  const failed = outcomes.filter((o) => !o.ok);
  await recordPushActivities(db, date, outcomes, actorId);

  return { date, pushed: outcomes.length - failed.length, failed: failed.length, staleCount: preview.remove.length, outcomes };
}

/** Same MERGE payload as pushDay plus selectedDriver, so nothing else on the stop is disturbed. */
export async function assignDriver(db: Db, deps: CalendarDeps, orderNo: string, date: string, driverSerial: string, actorId: string | null = null): Promise<void> {
  const target = (await buildPlannedOrders(db, deps, date)).find((o) => o.orderNo === orderNo);
  if (!target) throw new Error(`No planned delivery ${orderNo} for ${date} — cannot assign a driver`);
  await createOrder({ ...target.payload, selectedDriver: { driverSerial } });
  await recordPushActivities(db, date, [{ orderNo, customerName: target.customerName, ok: true, message: "Reassigned" }], actorId, () => `Reassigned to driver ${driverSerial}`);
}

export async function pushOneDelivery(db: Db, deps: CalendarDeps, orderNo: string, date: string, actorId: string | null = null): Promise<void> {
  const target = (await buildPlannedOrders(db, deps, date)).find((o) => o.orderNo === orderNo);
  if (!target) throw new Error(`No planned delivery ${orderNo} for ${date} — nothing to push`);
  await createOrder(target.payload);
  await recordPushActivities(db, date, [{ orderNo, customerName: target.customerName, ok: true, message: "Sent" }], actorId);
}

/** Unlike removeStops, does not require the preview to have flagged the stop stale. */
export async function removeOneDelivery(db: Db, orderNo: string, date: string, actorId: string | null = null): Promise<void> {
  const [own] = await db.select({ id: s.deliveries.id }).from(s.deliveries).where(eq(s.deliveries.publicId, orderNo)).limit(1);
  if (!own) throw new ValidationError("Not one of our deliveries");
  await deleteOrder(orderNo);
  await recordPushActivities(db, date, [{ orderNo, customerName: orderNo, ok: true, message: "Removed" }], actorId, () => "Removed from OptimoRoute (manual)");
}

/** Staleness is re-checked against a fresh read: deleting from a minute-old preview could take a live stop off a driver's route. */
export async function removeStops(db: Db, deps: CalendarDeps, date: string, orderNos: string[], actorId: string | null = null): Promise<RemoveResult> {
  if (orderNos.length === 0) return { date, removed: 0, failed: 0, skipped: [], outcomes: [] };

  const [onOptimo, planned, known] = await Promise.all([searchOrdersForDate(date), buildPlannedOrders(db, deps, date), selectKnown(db, orderNos)]);
  const onOptimoNos = new Set(onOptimo.map((o) => o.data?.orderNo?.trim()).filter((n): n is string => !!n));
  const plannedNos = new Set(planned.map((o) => o.orderNo));
  const ourNos = new Set(known);
  const requested = new Set(orderNos);
  const isStale = (o: string) => onOptimoNos.has(o) && ourNos.has(o) && !plannedNos.has(o);

  const targets = [...requested].filter(isStale);
  const skipped = [...requested].filter((o) => !isStale(o));

  const outcomes = await withConcurrency(targets, async (orderNo): Promise<PushOutcome> => {
    try {
      await deleteOrder(orderNo);
      return { orderNo, customerName: orderNo, ok: true, message: "Removed" };
    } catch (e) {
      return { orderNo, customerName: orderNo, ok: false, message: e instanceof Error ? e.message : "Unknown error" };
    }
  });

  const failed = outcomes.filter((o) => !o.ok);
  await recordPushActivities(
    db,
    date,
    outcomes.map((o) => ({ ...o, message: o.ok ? "removed" : o.message })),
    actorId,
    (o) => (o.ok ? `Removed from OptimoRoute for ${date}` : `OptimoRoute removal failed: ${o.message}`),
  );

  return { date, removed: outcomes.length - failed.length, failed: failed.length, skipped, outcomes };
}

/** One activity row per delivery, so "why was this customer not delivered?" is answerable from the order log. */
async function recordPushActivities(
  db: Db,
  date: string,
  outcomes: PushOutcome[],
  actorId: string | null,
  describe: (o: PushOutcome) => string = (o) => (o.ok ? `Sent to OptimoRoute for ${date}` : `OptimoRoute push failed: ${o.message}`),
): Promise<void> {
  if (outcomes.length === 0) return;
  const byPublicId = new Map<string, { id: string; orderId: string; organizationId: string | null }>();
  const nos = outcomes.map((o) => o.orderNo);
  for (let i = 0; i < nos.length; i += 90) {
    const found = await db
      .select({ id: s.deliveries.id, publicId: s.deliveries.publicId, orderId: s.deliveries.orderId, organizationId: s.orders.organizationId })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .where(inArray(s.deliveries.publicId, nos.slice(i, i + 90)));
    for (const r of found) byPublicId.set(r.publicId, r);
  }

  const now = Date.now();
  const rows = outcomes.flatMap((o) => {
    const delivery = byPublicId.get(o.orderNo);
    if (!delivery) return [];
    return [{ orderId: delivery.orderId, deliveryId: delivery.id, type: "route_pushed" as const, note: describe(o), createdBy: actorId, organizationId: delivery.organizationId, createdAt: now }];
  });
  // 9 columns a row, 100 bound values a statement.
  for (let i = 0; i < rows.length; i += 8) await db.insert(s.orderActivities).values(rows.slice(i, i + 8) as never);
}

export async function getDeliveryActivities(db: Db, orderNo: string): Promise<DeliveryActivity[]> {
  const [delivery] = await db.select({ id: s.deliveries.id }).from(s.deliveries).where(eq(s.deliveries.publicId, orderNo)).limit(1);
  if (!delivery) return [];
  return db
    .select({ id: s.orderActivities.publicId, type: s.orderActivities.type, note: s.orderActivities.note, createdAt: s.orderActivities.createdAt })
    .from(s.orderActivities)
    .where(eq(s.orderActivities.deliveryId, delivery.id))
    .orderBy(desc(s.orderActivities.createdAt));
}
