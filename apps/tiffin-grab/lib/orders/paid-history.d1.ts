import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { CAPTURED } from "@/lib/payments/status";
import { WP_PREFIX } from "./wordpress-import";

/**
 * The one definition of "not a new customer": ever paid (a refund does not make them new again), or a migrated WordPress customer
 * whose imported orders carry no payment row. An abandoned checkout or failed card does not count.
 */
export async function hasPaidOrder(db: Db, userId: string): Promise<boolean> {
  const captured = sql.join(CAPTURED.map((x) => sql`${x}`), sql`, `);
  const rows = await db.all(sql`
    select 1 from orders o left join payments p on p.order_id = o.id
    where o.user_id = ${userId} and (p.status in (${captured}) or o.deployment_id like ${WP_PREFIX + "%"}) limit 1`);
  return rows.length > 0;
}
