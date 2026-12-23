import { ValidationError } from "@foundry/commons";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { fromCents } from "@/lib/money";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type LedgerDirection = typeof s.ledgerEntries.$inferSelect.direction;
export type LedgerEntryType = typeof s.ledgerEntries.$inferSelect.type;

export interface LedgerRecordInput {
  userId: string;
  orderId?: string | null;
  paymentId?: string | null;
  direction: LedgerDirection;
  type: LedgerEntryType;
  /** Dollars; stored as integer cents (scale 2). */
  amount: number | string;
  memo?: string | null;
  providerEventId?: string | null;
  organizationId?: string | null;
}

function normalizeDollars(amount: number | string): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(n)) throw new ValidationError("Invalid ledger amount");
  return n.toFixed(2);
}

/** Append-only money ledger write; stamps `createdBy` from the actor parameter, never from input. */
export async function recordLedgerEntry(
  db: Db,
  input: LedgerRecordInput,
  actorId: string | null = null,
): Promise<void> {
  await db.insert(s.ledgerEntries).values({
    userId: input.userId,
    orderId: input.orderId ?? null,
    paymentId: input.paymentId ?? null,
    direction: input.direction,
    type: input.type,
    amount: normalizeDollars(input.amount),
    memo: input.memo ?? null,
    providerEventId: input.providerEventId ?? null,
    organizationId: input.organizationId ?? null,
    createdBy: actorId,
  } as never);
}

/**
 * Total spent = SUM(payment credits) - SUM(refund debits) in dollars ("123.40").
 * `discount` rows record the give-up, not customer spend.
 * Staff callers pass their `visible` orgs (entries are scoped through `orders.organization_id`, failing closed on empty);
 * customer self-views pass `"all"`.
 */
export async function totalSpent(db: Db, userId: string, visible: Visible): Promise<string> {
  if (noVisibleOrgs(visible)) return "0.00";
  // ledger_entries.amount is stored in integer cents (scale 2); aggregate in cents and convert once at the edge.
  const spentExpr = sql<number>`cast(coalesce(sum(case when ${s.ledgerEntries.type} = 'payment' then ${s.ledgerEntries.amount} else 0 end), 0) - coalesce(sum(case when ${s.ledgerEntries.type} = 'refund' then ${s.ledgerEntries.amount} else 0 end), 0) as integer)`;
  if (visible === "all") {
    const [row] = await db
      .select({ spentCents: spentExpr })
      .from(s.ledgerEntries)
      .where(eq(s.ledgerEntries.userId, userId));
    return fromCents(row?.spentCents ?? 0);
  }
  const [row] = await db
    .select({ spentCents: spentExpr })
    .from(s.ledgerEntries)
    .innerJoin(s.orders, eq(s.orders.id, s.ledgerEntries.orderId))
    .where(and(eq(s.ledgerEntries.userId, userId), orgScope(s.orders.organizationId, visible)));
  return fromCents(row?.spentCents ?? 0);
}

/**
 * Total savings = SUM(discount debits) in dollars ("12.50").
 * Both coupon and wallet redemptions land as `discount` rows.
 * Scoped through `orders.organization_id` when `visible` is an org list; fails closed on empty.
 */
export async function totalSavings(db: Db, userId: string, visible: Visible): Promise<string> {
  if (noVisibleOrgs(visible)) return "0.00";
  const discountExpr = sql<number>`cast(coalesce(sum(case when ${s.ledgerEntries.type} = 'discount' then ${s.ledgerEntries.amount} else 0 end), 0) as integer)`;
  if (visible === "all") {
    const [row] = await db
      .select({ discountedCents: discountExpr })
      .from(s.ledgerEntries)
      .where(eq(s.ledgerEntries.userId, userId));
    return fromCents(row?.discountedCents ?? 0);
  }
  const [row] = await db
    .select({ discountedCents: discountExpr })
    .from(s.ledgerEntries)
    .innerJoin(s.orders, eq(s.orders.id, s.ledgerEntries.orderId))
    .where(and(eq(s.ledgerEntries.userId, userId), orgScope(s.orders.organizationId, visible)));
  return fromCents(row?.discountedCents ?? 0);
}

/** Append-only: never delete a ledger row. */
export function deleteLedgerEntry(): never {
  throw new Error("ledger_entries is append-only");
}
