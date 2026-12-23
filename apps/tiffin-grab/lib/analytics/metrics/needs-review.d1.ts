import { and, desc, or, sql } from "drizzle-orm";
import { round2 } from "@foundry/commons/util/money";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { CAPTURED } from "@/lib/payments/status";
import { methodWhere, moneyDate } from "./money.d1";
import { REVIEW_REASON_LABEL, type NeedsReviewRow, type ReviewReason } from "./needs-review.pure";
import { dateWhere, noOrgs, ordersScope } from "./scope.d1";

export { REVIEW_REASON_LABEL, type NeedsReviewRow, type ReviewReason };

const capturedSql = sql.join(CAPTURED.map((st) => sql`${st}`), sql`, `);
const noLedgerRefund = sql`not exists (select 1 from ledger_entries le where le.payment_id = p.id and le.type = 'refund')`;

// Explicit `orders.` references keep correlation intact inside subqueries of a single-table `from(s.orders)`.
// payments.amount, payments.surcharge_amount and ledger_entries.amount are integer cents; pricing_snapshot.total is dollars.
const paidCents = sql`(select coalesce(sum(p.amount), 0) from payments p where p.order_id = orders.id and p.status in (${capturedSql}))`;
const refundsCents = sql`(select coalesce(sum(le.amount * coalesce(cast(p.amount as real) / nullif(p.amount + p.surcharge_amount, 0), 1.0)), 0.0) from ledger_entries le left join payments p on p.id = le.payment_id where le.type = 'refund' and (le.order_id = orders.id or p.order_id = orders.id))`;
const totalCents = sql`(cast(json_extract(orders.pricing_snapshot, '$.total') as real) * 100.0)`;
const legacyRefundedCents = sql`(select coalesce(sum(p.amount), 0) from payments p where p.order_id = orders.id and p.status = 'refunded' and ${noLedgerRefund})`;
const keptCents = sql`(${paidCents} - ${refundsCents} - ${legacyRefundedCents})`;

const cancelledPaid = sql`(orders.status = 'cancelled' and ${keptCents} > 1.0)`;
const partlyRefunded = sql`(${refundsCents} > 1.0 and ${keptCents} > 1.0)`;
const paidNeTotal = sql`(${keptCents} > 1.0 and abs((${paidCents} - ${legacyRefundedCents}) - ${totalCents}) > 1.0)`;
const refundedNoLedger = sql`exists (select 1 from payments p where p.order_id = orders.id and p.status = 'refunded' and ${noLedgerRefund})`;

/**
 * Orders whose money looks wrong. Dated by capture: an order qualifies when one of its captured
 * payments falls in the window; the figures then cover all of that order's payments.
 */
export async function needsReviewRows(db: Db, scope: AnalyticsScope): Promise<NeedsReviewRow[]> {
  if (noOrgs(scope)) return [];
  const inWindow = sql`exists (select 1 from payments where payments.order_id = orders.id and payments.status in (${capturedSql}) and ${and(methodWhere(scope), dateWhere(moneyDate, scope)) ?? sql`1 = 1`})`;
  const rows = await db
    .select({
      orderPublicId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      fullName: s.orders.fullName,
      status: s.orders.status,
      paidCents: sql<number>`${paidCents}`,
      totalCents: sql<number | null>`${totalCents}`,
      diffCents: sql<number>`case when coalesce(${paidNeTotal}, 0) then (${paidCents} - ${legacyRefundedCents}) - coalesce(${totalCents}, 0) else ${keptCents} - coalesce(${totalCents}, 0) end`,
      keptCents: sql<number>`${keptCents}`,
      isCancelledPaid: sql<number>`${cancelledPaid}`,
      isPaidNeTotal: sql<number>`coalesce(${paidNeTotal}, 0)`,
      isPartlyRefunded: sql<number>`${partlyRefunded}`,
      isRefundedNoLedger: sql<number>`${refundedNoLedger}`,
    })
    .from(s.orders)
    .where(and(ordersScope(scope), inWindow, or(cancelledPaid, paidNeTotal, partlyRefunded, refundedNoLedger)))
    .orderBy(desc(s.orders.createdAt));

  return rows.map((r) => {
    const reasons: ReviewReason[] = [];
    if (Number(r.isCancelledPaid)) reasons.push("cancelled_paid");
    if (Number(r.isPaidNeTotal)) reasons.push("paid_ne_total");
    if (Number(r.isPartlyRefunded)) reasons.push("partly_refunded");
    if (Number(r.isRefundedNoLedger)) reasons.push("refunded_no_ledger");
    return {
      orderPublicId: r.orderPublicId,
      deploymentId: r.deploymentId,
      fullName: r.fullName,
      status: r.status,
      paid: round2(Number(r.paidCents) / 100),
      total: round2(Number(r.totalCents ?? 0) / 100),
      diff: round2(Number(r.diffCents) / 100),
      kept: round2(Number(r.keptCents) / 100),
      reasons,
    };
  });
}
