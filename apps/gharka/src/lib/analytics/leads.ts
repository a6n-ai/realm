import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { createLeadSourceService } from "../lead-sources/service";
import { sourceName } from "../lead-sources/schemas";
import { orderFilter, type Scope } from "./scope";

export type RenewalRound = { round: number; due: number; renewed: number; ratePct: number | null };

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export async function leadsReport(db: CrmDb, org: string, scope: Scope) {
  const facets = sql`${scope.plan ? sql` AND i.plan_interest = ${scope.plan}` : sql``}${scope.size ? sql` AND i.tier_interest = ${scope.size}` : sql``}`;
  const received = sql`i.organization_id = ${org} AND i.created_at >= ${scope.fromMs} AND i.created_at <= ${scope.toMs}${facets}`;
  const happened = sql`FROM inquiry_activity a JOIN inquiries i ON i.id = a.inquiry_id AND i.organization_id = a.organization_id
    WHERE a.organization_id = ${org} AND a.created_at >= ${scope.fromMs} AND a.created_at <= ${scope.toMs}${facets}`;
  const lost = sql`a.type = 'stage_change' AND json_extract(a.data, '$.to') = 'lost'`;

  const [stageRows, sourceRows, [events], [direct], lostReasons, roundRows, sources] = await Promise.all([
    db.all<{ stage: string; n: number }>(sql`SELECT i.stage, count(*) AS n FROM inquiries i WHERE ${received} GROUP BY i.stage`),
    db.all<{ key: string | null; total: number; converted: number; lost: number }>(sql`SELECT i.source AS key, count(*) AS total,
        sum(i.stage = 'converted') AS converted, sum(i.stage = 'lost') AS lost
      FROM inquiries i WHERE ${received} GROUP BY i.source ORDER BY total DESC, key`),
    db.all<{ converted: number; lost: number }>(sql`SELECT count(DISTINCT CASE WHEN a.type = 'converted' THEN a.inquiry_id END) AS converted,
        count(DISTINCT CASE WHEN ${lost} THEN a.inquiry_id END) AS lost ${happened}`),
    // Bought without ever being a lead: the customer's first order is in range and no inquiry points at them.
    db.all<{ n: number }>(sql`SELECT count(DISTINCT o.customer_id) AS n FROM orders o
      WHERE o.organization_id = ${org} AND o.status != 'cancelled' AND o.created_at >= ${scope.fromMs} AND o.created_at <= ${scope.toMs}${orderFilter(scope)}
        AND NOT EXISTS (SELECT 1 FROM orders e WHERE e.organization_id = ${org} AND e.customer_id = o.customer_id AND e.status != 'cancelled' AND e.created_at < o.created_at)
        AND NOT EXISTS (SELECT 1 FROM inquiries i WHERE i.organization_id = ${org} AND (i.customer_id = o.customer_id OR i.order_id = o.id))`),
    db.all<{ reason: string; n: number }>(sql`SELECT coalesce(json_extract(a.data, '$.reason'), 'other') AS reason, count(DISTINCT a.inquiry_id) AS n
      ${happened} AND ${lost} GROUP BY reason ORDER BY n DESC, reason`),
    // Renewal N is due when a customer's Nth plan ends; it is renewed by any later order that is not cancelled.
    db.all<{ round: number; due: number; renewed: number }>(sql`WITH ranked AS (
        SELECT id, row_number() OVER w AS rank, count(*) OVER (PARTITION BY customer_id) AS plans
        FROM orders WHERE organization_id = ${org} AND status != 'cancelled'
        WINDOW w AS (PARTITION BY customer_id ORDER BY created_at, id)
      ), ends AS (
        SELECT order_id, max(date) AS last FROM deliveries WHERE organization_id = ${org} AND status != 'cancelled' GROUP BY order_id
      )
      SELECT min(r.rank, 4) AS round, count(*) AS due, sum(r.plans > r.rank) AS renewed
      FROM ranked r JOIN ends e ON e.order_id = r.id JOIN orders o ON o.id = r.id AND o.organization_id = ${org}
      WHERE e.last >= ${scope.from} AND e.last <= ${scope.to}${orderFilter(scope)}
      GROUP BY min(r.rank, 4)`),
    createLeadSourceService(db, org).list(),
  ]);

  const total = stageRows.reduce((s, r) => s + r.n, 0);
  return {
    total,
    converted: events!.converted,
    lost: events!.lost,
    direct: direct!.n,
    // Of the leads received in range, so it cannot pass 100%.
    conversionRatePct: pct(stageRows.find((r) => r.stage === "converted")?.n ?? 0, total),
    stages: Object.fromEntries(stageRows.map((r) => [r.stage, r.n])) as Record<string, number>,
    sources: sourceRows.map((r) => ({
      key: r.key ?? "none",
      source: r.key ? sourceName(sources, r.key) : "No source",
      total: r.total,
      converted: r.converted,
      lost: r.lost,
      conversionRatePct: pct(r.converted, r.total)!,
    })),
    lostReasons,
    rounds: [1, 2, 3, 4].map((round): RenewalRound => {
      const r = roundRows.find((x) => x.round === round);
      return { round, due: r?.due ?? 0, renewed: r?.renewed ?? 0, ratePct: pct(r?.renewed ?? 0, r?.due ?? 0) };
    }),
  };
}
