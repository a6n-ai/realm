import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Permission } from "../auth/permissions";
import { startWindow, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";

/** Each figure is null for a viewer who may not read it, and is then never queried. */
export type Overview = {
  today: string;
  orders: { deliveriesToday: number; activePlans: number; endingSoon: number; unpaid: number } | null;
  leads: { open: number; due: number } | null;
  collectedThisMonthAed: number | null;
};

// Dubai keeps UTC+4 all year.
const DUBAI = "+04:00";

export function createOverviewService(db: CrmDb, org: string, now: () => number = Date.now) {
  const one = async <T>(query: ReturnType<typeof sql>) => (await db.all<T>(query))[0] as T;

  return {
    async glance(permissions: readonly Permission[]): Promise<Overview> {
      const can = (p: Permission) => permissions.includes(p);
      const today = toIso(startWindow(new Date(now()), await createSettingsService(db, org, now).rules()).today);

      const orders = can("order:read")
        ? await one<NonNullable<Overview["orders"]>>(sql`WITH span AS (
              SELECT order_id, min(date) AS first_date, max(date) AS last_date, sum(date >= ${today}) AS remaining
              FROM deliveries WHERE organization_id = ${org} AND status = 'scheduled' GROUP BY order_id)
            SELECT
              (SELECT count(*) FROM deliveries WHERE organization_id = ${org} AND status = 'scheduled' AND date = ${today}) AS deliveriesToday,
              count(CASE WHEN s.first_date <= ${today} AND s.last_date >= ${today} THEN 1 END) AS activePlans,
              count(CASE WHEN s.remaining BETWEEN 1 AND 3 AND NOT EXISTS (SELECT 1 FROM orders n
                WHERE n.organization_id = ${org} AND n.customer_id = o.customer_id AND n.status = 'active' AND n.created_at > o.created_at) THEN 1 END) AS endingSoon,
              count(CASE WHEN o.payment_status IN ('unpaid', 'partial') THEN 1 END) AS unpaid
            FROM orders o LEFT JOIN span s ON s.order_id = o.id
            WHERE o.organization_id = ${org} AND o.status = 'active'`)
        : null;

      const leads = can("inquiry:read")
        ? await one<NonNullable<Overview["leads"]>>(sql`SELECT
              count(CASE WHEN stage NOT IN ('converted', 'lost') THEN 1 END) AS open,
              count(CASE WHEN stage NOT IN ('converted', 'lost') AND next_follow_up_at <= ${now()} THEN 1 END) AS due
            FROM inquiries WHERE organization_id = ${org}`)
        : null;

      const month = Date.parse(`${today.slice(0, 7)}-01T00:00:00${DUBAI}`);
      const collectedThisMonthAed = can("payment:read")
        ? (await one<{ fils: number }>(sql`SELECT coalesce(sum(amount - refunded), 0) AS fils FROM payments
            WHERE organization_id = ${org} AND status = 'paid' AND paid_at >= ${month}`)).fils / 100
        : null;

      return { today, orders, leads, collectedThisMonthAed };
    },
  };
}
