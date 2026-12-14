import { makePublicId } from "@foundry/database";
import { ValidationError } from "@foundry/commons";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";

type Order = { id: string; userId: string | null; planId: string; organizationId: string | null; startDate: string; status: string; deploymentId: string };

/** What starting an order needs from the delivery and calendar services, which move separately. */
export type StartDeps = {
  /** The category the overlap rule groups by. */
  foodCategory(db: Db, order: Order): Promise<string>;
  /** First bookable start at or after the customer's chosen day (holidays and allowed days applied). */
  startDateFor(db: Db, order: Order): Promise<string>;
  /** Throws ValidationError when the plan cannot occupy that window (holiday, or overlap with the customer's other plans). */
  assertStartable(db: Db, order: Order, startDate: string): Promise<void>;
  /** Writes the delivery rows for an order that has just gone active. Idempotent per (order, delivery date). */
  scheduleDeliveries(db: Db, order: Order, startDate: string): Promise<void>;
  /** One staff alert per order. */
  flag(db: Db, order: Order, note: string): Promise<void>;
};

const newActivityId = makePublicId("oac");
const START_LOCK_MS = 60_000;

/**
 * A pending card order starts when its payment settles; the money is already in, so a start that cannot happen leaves the
 * order pending with a note for staff. Two things must be exclusive: the pending-to-active flip (guarded UPDATE, one winner)
 * and the overlap check against the customer's other plans, which reads before it writes. The second is serialized with a
 * per-customer-and-category lease that EVERY path that activates a plan must take (activate, reschedule, this one).
 */
export async function startPaidStripeOrder(db: Db, order: Order, actorId: string | null, deps: StartDeps): Promise<{ started: boolean; reason?: string }> {
  const [cur] = await db.all<{ status: string }>(sql`SELECT status FROM orders WHERE id = ${order.id}`);
  if (cur && (cur.status === "cancelled" || cur.status === "completed")) {
    await note(db, order, actorId, `Paid on a ${cur.status} order — refund needed`, deps);
    return { started: false, reason: `order is ${cur.status}` };
  }
  if (cur?.status !== "pending") return { started: false, reason: `order is ${cur?.status ?? "missing"}` };

  const category = await deps.foodCategory(db, order);
  const key = `plan-start:${order.userId}:${category}`;
  const holder = crypto.randomUUID();
  // The money is in, so a busy lease is retried briefly and then thrown: the step runner (or the repair sweep) runs this again.
  let got = false;
  for (let i = 0; i < 20 && !(got = await acquireLease(key, holder, START_LOCK_MS)); i++) await new Promise((r) => setTimeout(r, 100));
  if (!got) throw new Error(`plan start busy for customer ${order.userId}; will retry`);
  try {
    const startDate = await deps.startDateFor(db, order);
    try {
      await deps.assertStartable(db, order, startDate);
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      await note(db, order, actorId, `Paid, but could not start: ${e.message}`, deps);
      return { started: false, reason: e.message };
    }
    const won = await db.all<{ id: string }>(sql`UPDATE orders SET status = 'active', start_date = ${startDate}, updated_by = ${actorId}, updated_at = ${Date.now()} WHERE id = ${order.id} AND status = 'pending' RETURNING id`);
    if (!won.length) {
      // Lost the flip: someone else started it (quiet), or staff ended it after the first look (money is in, flag it).
      const [now] = await db.all<{ status: string }>(sql`SELECT status FROM orders WHERE id = ${order.id}`);
      if (now && (now.status === "cancelled" || now.status === "completed")) {
        await note(db, order, actorId, `Paid on a ${now.status} order — refund needed`, deps);
        return { started: false, reason: `order is ${now.status}` };
      }
      return { started: false, reason: "order is no longer pending" };
    }
    await db.run(sql`
      INSERT INTO order_activities (id, created_at, order_id, type, from_status, to_status, note, created_by, organization_id)
      VALUES (${newActivityId()}, ${Date.now()}, ${order.id}, 'activated', 'pending', 'active', ${startDate === order.startDate ? null : `Start moved to ${startDate}`}, ${actorId}, ${order.organizationId})`);
    // A crash between the flip and here leaves an active order with no deliveries: the repair sweep (ordersMissingDeliveries) finds it.
    await deps.scheduleDeliveries(db, order, startDate);
    return { started: true };
  } finally {
    await releaseLease(key, holder).catch(() => {});
  }
}

async function note(db: Db, order: Order, actorId: string | null, text: string, deps: StartDeps) {
  await db.run(sql`
    INSERT INTO order_activities (id, created_at, order_id, type, note, created_by, organization_id)
    SELECT ${newActivityId()}, ${Date.now()}, ${order.id}, 'note', ${text}, ${actorId}, ${order.organizationId}
    WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${order.id} AND type = 'note' AND note = ${text})`);
  await deps.flag(db, order, text);
}
