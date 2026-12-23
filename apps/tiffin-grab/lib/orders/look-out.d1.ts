import { sql } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";

const newActivityId = makePublicId("oac");
const TICKET_NOTE = "Support ticket: ";

type D1Like = { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<{ results: unknown[] }[]> };
const raw = (db: Db) => (db as unknown as { $client: D1Like }).$client;

/** An ended order (completed or cancelled) has nothing left to watch, so it leaves the Look out for tab. */
export async function clearLookOutOnEnd(db: Db, orderId: string, why: string): Promise<void> {
  const d1 = raw(db);
  // The note is written first, from the order's state before the clear, in the same atomic batch.
  await d1.batch([
    d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, type, note, organization_id) SELECT ?1, ?2, id, 'note', ?3, organization_id FROM orders WHERE id = ?4 AND look_out_at IS NOT NULL`).bind(newActivityId(), Date.now(), `Look out for cleared: ${why}`, orderId),
    d1.prepare(`UPDATE orders SET look_out_at = NULL, look_out_by = NULL, look_out_note = NULL WHERE id = ?1 AND look_out_at IS NOT NULL`).bind(orderId),
  ]);
}

/**
 * Any staff member flags an order the whole team should watch (always with why), or clears the flag. The log line is chosen from the
 * order's state inside the same batch, so two staff marking at once log one "Marked" and one "note changed", never two "Marked".
 */
export async function setOrderLookOut(db: Db, orderId: string, on: boolean, note: string, actorId: string | null = null): Promise<void> {
  const reason = note.trim();
  if (!reason) throw new ValidationError(on ? "Add a note on what to look out for" : "Add a note on why it is being unmarked");
  if (reason.length > 300) throw new ValidationError("Keep the note under 300 characters");
  const [order] = await db.all<{ id: string }>(sql`SELECT id FROM orders WHERE id = ${orderId}`);
  if (!order) throw new NotFoundError("Order not found");
  const d1 = raw(db);
  const now = Date.now();
  const log = (text: string, guard: string) =>
    d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, type, note, created_by, organization_id) SELECT ?1, ?2, id, 'note', ${text}, ?3, organization_id FROM orders WHERE id = ?4 ${guard}`);
  if (!on) {
    await d1.batch([
      log("?5", "AND look_out_at IS NOT NULL").bind(newActivityId(), now, actorId, orderId, `Look out for cleared: ${reason}`),
      d1.prepare(`UPDATE orders SET look_out_at = NULL, look_out_by = NULL, look_out_note = NULL WHERE id = ?1 AND look_out_at IS NOT NULL`).bind(orderId),
    ]);
    return;
  }
  await d1.batch([
    log("CASE WHEN look_out_at IS NULL THEN ?5 ELSE ?6 END", "").bind(newActivityId(), now, actorId, orderId, `Marked look out for: ${reason}`, `Look out for note changed: ${reason}`),
    d1.prepare(`UPDATE orders SET look_out_at = ?2, look_out_by = ?3, look_out_note = ?4 WHERE id = ?1`).bind(orderId, now, actorId, reason),
  ]);
}

/** A support ticket puts its order on the look-out list. A flag staff already set is left alone. */
export async function lookOutForTicket(db: Db, orderId: string, subject: string): Promise<void> {
  const note = `${TICKET_NOTE}${subject}`.slice(0, 300);
  const d1 = raw(db);
  const [, flagged] = await d1.batch([
    d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ?1, ?2, id, 'note', ?3 FROM orders WHERE id = ?4 AND look_out_at IS NULL`).bind(newActivityId(), Date.now(), `Marked look out for: ${note}`, orderId),
    d1.prepare(`UPDATE orders SET look_out_at = ?2, look_out_by = NULL, look_out_note = ?3 WHERE id = ?1 AND look_out_at IS NULL`).bind(orderId, Date.now(), note),
  ]);
  void flagged;
}

/**
 * A resolved ticket takes its order back off the list, but only a flag a ticket set: one staff marked or edited carries their name and
 * stays. Another ticket still open on the order keeps it.
 */
export async function clearTicketLookOut(db: Db, orderId: string): Promise<void> {
  const d1 = raw(db);
  const cond = `id = ?1 AND look_out_at IS NOT NULL AND look_out_by IS NULL AND look_out_note LIKE '${TICKET_NOTE}%' AND NOT EXISTS (SELECT 1 FROM tickets WHERE order_id = ?1 AND status NOT IN ('resolved', 'closed'))`;
  await d1.batch([
    d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ?2, ?3, id, 'note', 'Look out for cleared: support ticket resolved' FROM orders WHERE ${cond}`).bind(orderId, newActivityId(), Date.now()),
    d1.prepare(`UPDATE orders SET look_out_at = NULL, look_out_by = NULL, look_out_note = NULL WHERE ${cond}`).bind(orderId),
  ]);
}
