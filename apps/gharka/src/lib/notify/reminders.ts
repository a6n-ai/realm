import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { owedOf } from "../payments/service";
import { addDays, startWindow, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import { emailStmt } from "./outbox";
import type { RemindersInput } from "./schemas";

const DAY = 86_400_000;
// Local hours in which a reminder may go out: not at night.
const FIRST_HOUR = 9;
const LAST_HOUR = 20;

/** The kitchen's date as ISO when it is daytime there, else null: mail does not go out at night. */
export function daytimeToday(at: number, rules: Parameters<typeof startWindow>[1] & { timeZone: string }): string | null {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: rules.timeZone, hour: "2-digit", hourCycle: "h23" }).format(at));
  if (hour < FIRST_HOUR || hour >= LAST_HOUR) return null;
  return toIso(startWindow(new Date(at), rules).today);
}

export type Reminders = RemindersInput;

export function createReminderService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async get(): Promise<Reminders> {
      const [row] = await db.all<{ pay: number | null; renew: number | null }>(
        sql`SELECT payment_reminder_days AS pay, renewal_reminder_days AS renew FROM notification_settings WHERE organization_id = ${org}`,
      );
      return { paymentDays: row?.pay ?? null, renewalDays: row?.renew ?? null };
    },

    async save(input: Reminders, actor: Actor): Promise<void> {
      const at = now();
      await db.run(sql`INSERT INTO notification_settings (id, created_at, created_by, updated_at, updated_by, organization_id, payment_reminder_days, renewal_reminder_days)
        VALUES (${newId("nst")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.paymentDays}, ${input.renewalDays})
        ON CONFLICT (organization_id) DO UPDATE SET payment_reminder_days = excluded.payment_reminder_days,
          renewal_reminder_days = excluded.renewal_reminder_days, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },
  };
}

/**
 * Queues each kitchen's due reminders: one email per order and kind, ever (the key is the order). Runs from the cron
 * and the queue, ahead of the send. Returns how many were queued.
 */
export async function queueReminders(db: CrmDb, at: number): Promise<number> {
  const kitchens = await db.all<{ org: string; pay: number | null; renew: number | null }>(
    sql`SELECT organization_id AS org, payment_reminder_days AS pay, renewal_reminder_days AS renew FROM notification_settings
      WHERE payment_reminder_days IS NOT NULL OR renewal_reminder_days IS NOT NULL`,
  );
  let queued = 0;
  for (const k of kitchens) {
    const today = daytimeToday(at, await createSettingsService(db, k.org, () => at).rules());
    if (!today) continue;

    if (k.pay !== null) {
      const due = await db.all<{ id: string; customer_id: string; total: number; plan_name: string }>(
        sql`SELECT o.id, o.customer_id, o.total, coalesce(p.name, o.plan_key) AS plan_name
          FROM orders o JOIN customers c ON c.id = o.customer_id AND coalesce(c.email, '') <> ''
          LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
          WHERE o.organization_id = ${k.org} AND o.status = 'active' AND o.payment_status IN ('unpaid', 'partial')
            AND o.created_at <= ${at - k.pay * DAY}
            AND EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.status = 'scheduled' AND d.date >= ${today})
            AND NOT EXISTS (SELECT 1 FROM relay_outbox r WHERE r.idempotency_key = 'payment_reminder:' || o.id)`,
      );
      for (const o of due) {
        const [owed] = await db.all<{ n: number }>(sql`SELECT ${owedOf(o.id)} AS n`);
        await atomic(db, () => [
          emailStmt({ org: k.org, event: "payment_reminder", key: `payment_reminder:${o.id}`, customerId: o.customer_id, at, vars: { planName: o.plan_name, total: owed!.n } }),
        ]);
        queued += 1;
      }
    }

    if (k.renew !== null) {
      const until = toIso(addDays(new Date(`${today}T00:00:00Z`), k.renew));
      const due = await db.all<{ id: string; customer_id: string; plan_name: string; last_date: string }>(
        sql`WITH span AS (SELECT order_id, max(date) AS last_date FROM deliveries WHERE organization_id = ${k.org} AND status = 'scheduled' GROUP BY order_id)
          SELECT o.id, o.customer_id, coalesce(p.name, o.plan_key) AS plan_name, s.last_date
          FROM orders o JOIN span s ON s.order_id = o.id JOIN customers c ON c.id = o.customer_id AND coalesce(c.email, '') <> ''
          LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
          WHERE o.organization_id = ${k.org} AND o.status = 'active' AND s.last_date >= ${today} AND s.last_date <= ${until}
            AND NOT EXISTS (SELECT 1 FROM orders n WHERE n.organization_id = ${k.org} AND n.customer_id = o.customer_id AND n.status = 'active' AND n.created_at > o.created_at)
            AND NOT EXISTS (SELECT 1 FROM relay_outbox r WHERE r.idempotency_key = 'renewal_reminder:' || o.id)`,
      );
      for (const o of due) {
        await atomic(db, () => [
          emailStmt({ org: k.org, event: "renewal_reminder", key: `renewal_reminder:${o.id}`, customerId: o.customer_id, at, vars: { planName: o.plan_name, endDate: o.last_date } }),
        ]);
        queued += 1;
      }
    }
  }
  return queued;
}
