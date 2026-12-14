// SQLite twins of lastTiffinSql / laterOrderSql in queries.ts (same rules, raw SQL over an explicit orders alias, since the PG fragments are bound to PG tables).
import { sql, type SQL } from "drizzle-orm";

const lastTiffin = (o: string) => `(select max(ld.delivery_date) from deliveries ld where ld.order_id = ${o}.id and ld.status <> 'cancelled')`;

/** An order's last tiffin: its latest non-cancelled delivery row. `o` is the orders alias. */
export const lastTiffinD1 = (o: string): SQL => sql.raw(lastTiffin(o));

/**
 * "Renewed": any later plan by the same customer in the same food category, unpaid and waitlisted included, cancelled never. Later means it
 * starts after this plan and runs at least as long (a parallel plan that ends first is not a renewal); a plan with no tiffins yet still counts.
 */
export const laterOrderD1 = (o: string): SQL => sql.raw(`exists (select 1 from orders next_order where next_order.user_id = ${o}.user_id and next_order.id <> ${o}.id
  and next_order.status in ('pending', 'waitlisted', 'active', 'paused', 'completed') and next_order.start_date > ${o}.start_date
  and coalesce((select max(nd.delivery_date) from deliveries nd where nd.order_id = next_order.id and nd.status <> 'cancelled'), '9999-12-31') >= coalesce(${lastTiffin(o)}, '0001-01-01')
  and exists (select 1 from plans np, plans cp where np.id = next_order.plan_id and cp.id = ${o}.plan_id and np.food_category = cp.food_category))`);
