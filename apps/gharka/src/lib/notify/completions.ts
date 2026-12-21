import { atomic } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { addDays, fromIso, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import { emailStmt } from "./outbox";
import { daytimeToday } from "./reminders";

/**
 * Queues the "plan finished" mail: one per order, for orders whose last delivery was yesterday or the day before.
 * The two-day window is what keeps the first run after a deploy from mailing every old order. Runs from the cron
 * beside the reminders. Returns how many were queued.
 */
export async function queueCompletions(db: CrmDb, at: number): Promise<number> {
  const kitchens = await db.all<{ org: string }>(sql`SELECT DISTINCT organization_id AS org FROM orders WHERE status = 'active'`);
  let queued = 0;
  for (const k of kitchens) {
    const today = daytimeToday(at, await createSettingsService(db, k.org, () => at).rules());
    if (!today) continue;
    const from = toIso(addDays(fromIso(today), -2));
    const to = toIso(addDays(fromIso(today), -1));
    const due = await db.all<{ id: string; customer_id: string; plan_name: string; last_date: string }>(
      sql`WITH span AS (SELECT order_id, max(date) AS last_date FROM deliveries WHERE organization_id = ${k.org} GROUP BY order_id)
        SELECT o.id, o.customer_id, coalesce(p.name, o.plan_key) AS plan_name, s.last_date
        FROM orders o JOIN span s ON s.order_id = o.id JOIN customers c ON c.id = o.customer_id AND coalesce(c.email, '') <> ''
        LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
        WHERE o.organization_id = ${k.org} AND o.status = 'active' AND s.last_date >= ${from} AND s.last_date <= ${to}
          AND NOT EXISTS (SELECT 1 FROM orders n WHERE n.organization_id = ${k.org} AND n.customer_id = o.customer_id AND n.status IN ('pending', 'active') AND n.id <> o.id AND n.created_at > o.created_at)
          AND NOT EXISTS (SELECT 1 FROM relay_outbox r WHERE r.idempotency_key = 'order_completed:' || o.id)`,
    );
    for (const o of due) {
      await atomic(db, () => [
        emailStmt({ org: k.org, event: "order_completed", key: `order_completed:${o.id}`, customerId: o.customer_id, at, vars: { planName: o.plan_name, endDate: o.last_date } }),
      ]);
      queued += 1;
    }
  }
  return queued;
}
