// The three money-path patterns as they would run on D1: no interactive transactions, so every guard lives inside a write.
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "../schema/index";

export type Db = DrizzleD1Database<typeof schema>;
const { orders, orderActivities, deliveries, relayOutbox } = schema;

// ---- 1. Outbox claim: was SELECT ... FOR UPDATE SKIP LOCKED + UPDATE in one transaction; now one statement.
export async function claimRelayOutbox(db: Db, limit: number, now: number, leaseMs: number) {
  const leaseAt = now + leaseMs;
  const due = db
    .select({ id: relayOutbox.id })
    .from(relayOutbox)
    .where(and(eq(relayOutbox.status, "pending"), lte(relayOutbox.nextAttemptAt, now)))
    .orderBy(asc(relayOutbox.nextAttemptAt))
    .limit(limit);
  return db.update(relayOutbox).set({ nextAttemptAt: leaseAt }).where(inArray(relayOutbox.id, due)).returning();
}

/** Writes only while this forwarder still holds the lease (same rule as before). */
export async function settleRelayOutbox(db: Db, row: { id: string; nextAttemptAt: number }, fields: Partial<typeof relayOutbox.$inferInsert>) {
  const done = await db
    .update(relayOutbox)
    .set(fields)
    .where(and(eq(relayOutbox.id, row.id), eq(relayOutbox.status, "pending"), eq(relayOutbox.nextAttemptAt, row.nextAttemptAt)))
    .returning({ id: relayOutbox.id });
  return done.length > 0;
}

// ---- 3. Delivery rows: D1 allows 100 bound parameters per statement, so rows go in chunks inside one db.batch (atomic).
export type NewDelivery = typeof deliveries.$inferInsert;

export function deliveryChunkSize(db: Db, sample: NewDelivery): number {
  const perRow = db.insert(deliveries).values(sample).toSQL().params.length;
  return Math.max(1, Math.floor(100 / perRow));
}

export async function materializeDeliveries(db: Db, rows: NewDelivery[]) {
  if (!rows.length) return;
  const size = deliveryChunkSize(db, rows[0]!);
  const stmts = [];
  for (let i = 0; i < rows.length; i += size) {
    stmts.push(db.insert(deliveries).values(rows.slice(i, i + size)).onConflictDoNothing());
  }
  await db.batch(stmts as [(typeof stmts)[number], ...(typeof stmts)[number][]]);
}

// ---- 2. Paid order start (startPaidStripeOrder): was lock + read + decide + write in one transaction.
// The guarded UPDATE is the single winner; activity and deliveries follow in one batch. If the worker dies between the two,
// the order is active without deliveries: materialize is idempotent (unique order+date), so a sweep or a retry repairs it.
export type StartResult = { started: boolean; reason?: string };

export async function startPaidOrder(
  db: Db,
  orderId: string,
  opts: { actorId: string | null; now: number; dates: (o: typeof orders.$inferSelect) => NewDelivery[]; crashAfterClaim?: boolean },
): Promise<StartResult> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { started: false, reason: "order is missing" };
  if (order.status === "cancelled" || order.status === "completed") {
    // Paid on an ended order: the money is in, nobody else flags it. Idempotent per order.
    await db.insert(orderActivities).values({ orderId, type: "note", note: `Paid on a ${order.status} order — refund needed`, createdBy: opts.actorId }).onConflictDoNothing();
    return { started: false, reason: `order is ${order.status}` };
  }
  if (order.status !== "pending") return { started: false, reason: `order is ${order.status}` };

  // The check is inside the write: only one caller sees a row come back.
  const won = await db
    .update(orders)
    .set({ status: "active", updatedBy: opts.actorId, updatedAt: opts.now })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
    .returning({ id: orders.id });
  if (!won.length) return { started: false, reason: "order is no longer pending" };
  if (opts.crashAfterClaim) throw new Error("worker died after claim");

  await db.insert(orderActivities).values({ orderId, type: "activated", fromStatus: "pending", toStatus: "active", createdBy: opts.actorId });
  await materializeDeliveries(db, opts.dates(order));
  return { started: true };
}

/** Repair sweep: active orders that have no delivery row at all. */
export async function ordersMissingDeliveries(db: Db) {
  return db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, "active"), sql`not exists (select 1 from ${deliveries} where ${deliveries.orderId} = ${orders.id})`));
}
