import { eachDate } from "@foundry/commons/util/dates";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Permission } from "../auth/permissions";
import { orderFilter, type Scope } from "./scope";

type Status = "scheduled" | "paused" | "cancelled";

/** Deliveries by delivery date. A stop is one scheduled delivery; a paused or cancelled day is none. */
export async function operationsReport(db: CrmDb, org: string, scope: Scope, permissions: readonly Permission[]) {
  const from = sql`FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id`;
  const where = sql`WHERE dl.organization_id = ${org} AND dl.date >= ${scope.from} AND dl.date <= ${scope.to}${orderFilter(scope)}`;
  const [rows, areas] = await Promise.all([
    db.all<{ day: string; status: Status; n: number }>(sql`SELECT dl.date AS day, dl.status, count(*) AS n ${from} ${where} GROUP BY dl.date, dl.status`),
    // Areas come from customers' addresses, so only for a viewer who may see those.
    permissions.includes("customer:read")
      ? db.all<{ label: string; n: number }>(sql`SELECT coalesce(min(trim(a.area)) || ', ' || a.emirate, 'No area') AS label, count(*) AS n ${from}
          LEFT JOIN customer_addresses a ON a.id = o.address_id AND a.organization_id = o.organization_id
          ${where} AND dl.status = 'scheduled'
          GROUP BY a.emirate, lower(trim(a.area)) ORDER BY n DESC, label`)
      : Promise.resolve(null),
  ]);

  const byDay = new Map<string, Record<Status, number>>();
  const totals: Record<Status, number> = { scheduled: 0, paused: 0, cancelled: 0 };
  for (const r of rows) {
    if (!(r.status in totals)) continue;
    const day = byDay.get(r.day) ?? { scheduled: 0, paused: 0, cancelled: 0 };
    day[r.status] += r.n;
    totals[r.status] += r.n;
    byDay.set(r.day, day);
  }
  const total = totals.scheduled + totals.paused + totals.cancelled;
  return {
    total,
    ...totals,
    pausedShare: total ? Math.round((totals.paused / total) * 1000) / 10 : null,
    days: [...eachDate(scope.from, scope.to)].map((day) => {
      const d = byDay.get(day) ?? { scheduled: 0, paused: 0, cancelled: 0 };
      return { day, ...d, total: d.scheduled + d.paused + d.cancelled };
    }),
    areas,
  };
}
