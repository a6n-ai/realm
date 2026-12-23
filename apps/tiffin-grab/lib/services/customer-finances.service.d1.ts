import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql } from "@foundry/database";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { payPageLines } from "@/lib/billing/pay-lines";
import { fromCents } from "@/lib/money";
import { cardPayClosed } from "@/lib/payments/card-pay-closed";
import { inStatuses, UNPAID } from "@/lib/payments/status";

export type BillPaymentSummary = {
  publicId: string;
  status: typeof s.payments.$inferSelect.status;
  method: typeof s.payments.$inferSelect.method;
  amount: string;
  note: string | null;
  providerRef: string | null;
  providerCheckedAt: number | null;
  cardBrand: string | null;
  cardLast4: string | null;
  surchargeAmount: string;
  cardPayable: boolean;
  addonLines: { label: string; amount: number }[] | null;
};

export type CustomerBill = {
  publicId: string;
  deploymentId: string;
  planName: string;
  mealSizeName: string;
  startDate: string;
  lastDeliveryDate: string | null;
  status: typeof s.orders.$inferSelect.status;
  total: string;
  createdAt: number;
  taxLines: { name: string; ratePct: number; amount: number }[];
  payments: BillPaymentSummary[];
};

export type BillView = Omit<CustomerBill, "payments"> & { payments: Omit<BillPaymentSummary, "providerRef" | "providerCheckedAt">[] };

export type MoneyLedgerTx = {
  publicId: string;
  type: typeof s.ledgerEntries.$inferSelect.type;
  direction: typeof s.ledgerEntries.$inferSelect.direction;
  amount: string;
  memo: string | null;
  createdAt: number;
  orderPublicId: string | null;
  orderDeploymentId: string | null;
  payment: {
    method: typeof s.payments.$inferSelect.method;
    cardBrand: string | null;
    cardLast4: string | null;
    providerRef: string | null;
    reference: string | null;
  } | null;
};

/** Customer-owned bills page, scoped by `userId`. */
export async function myBillsPage(db: Db, userId: string, page: PageRequest, now = Date.now()): Promise<Page<CustomerBill>> {
  const where = eq(s.orders.userId, userId);
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        publicId: s.orders.id,
        deploymentId: s.orders.deploymentId,
        planName: s.plans.name,
        mealSizeName: s.mealSizes.name,
        startDate: s.orders.startDate,
        status: s.orders.status,
        total: s.orders.total,
        createdAt: s.orders.createdAt,
        id: s.orders.id,
        snapshot: s.orders.pricingSnapshot,
      })
      .from(s.orders)
      .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
      .where(where)
      .orderBy(desc(s.orders.createdAt), sql`${s.orders}.rowid desc`)
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(s.orders).where(where),
  ]);
  const total = Number(counted?.count ?? 0);
  if (rows.length === 0) return { items: [], page: page.page, size: page.size, total };

  const idsJson = JSON.stringify(rows.map((r) => r.id));
  const [lastRows, payRows] = await Promise.all([
    db
      .select({ orderId: s.deliveries.orderId, last: sql<string>`max(${s.deliveries.deliveryDate})` })
      .from(s.deliveries)
      .where(sql`${s.deliveries.orderId} in (select value from json_each(${idsJson}))`)
      .groupBy(s.deliveries.orderId),
    db
      .select({
        orderId: s.payments.orderId,
        publicId: s.payments.id,
        status: s.payments.status,
        method: s.payments.method,
        amount: s.payments.amount,
        note: s.payments.note,
        providerRef: s.payments.providerRef,
        providerCheckedAt: s.payments.providerCheckedAt,
        cardBrand: s.payments.cardBrand,
        cardLast4: s.payments.cardLast4,
        surchargeAmount: s.payments.surchargeAmount,
        expiresAt: s.payments.expiresAt,
        addonRequest: s.payments.addonRequest,
      })
      .from(s.payments)
      .where(sql`${s.payments.orderId} in (select value from json_each(${idsJson}))`),
  ]);

  const lastByOrder = new Map(lastRows.map((r) => [r.orderId, r.last]));
  const orderStatus = new Map(rows.map((r) => [r.id, r.status]));
  const paysByOrder = new Map<string, BillPaymentSummary[]>();
  for (const p of payRows) {
    const addon = p.addonRequest ? payPageLines(p, { pricingSnapshot: null }) : null;
    const list = paysByOrder.get(p.orderId) ?? [];
    list.push({
      publicId: p.publicId,
      status: p.status,
      method: p.method,
      amount: p.amount,
      note: p.note,
      providerRef: p.providerRef,
      providerCheckedAt: p.providerCheckedAt,
      cardBrand: p.cardBrand,
      cardLast4: p.cardLast4,
      surchargeAmount: p.surchargeAmount,
      cardPayable:
        p.method === "stripe" &&
        inStatuses(UNPAID, p.status) &&
        !cardPayClosed(orderStatus.get(p.orderId) ?? "", p.expiresAt, now),
      addonLines: addon ? [...addon.lines, ...addon.taxLines] : null,
    });
    paysByOrder.set(p.orderId, list);
  }

  return {
    items: rows.map(({ id, snapshot, ...r }) => ({
      ...r,
      lastDeliveryDate: lastByOrder.get(id) ?? null,
      taxLines: (snapshot as { taxLines?: CustomerBill["taxLines"] } | null)?.taxLines ?? [],
      payments: paysByOrder.get(id) ?? [],
    })),
    page: page.page,
    size: page.size,
    total,
  };
}

/** Customer-owned money ledger page, scoped by `userId`. */
export async function myMoneyLedgerPage(
  db: Db,
  userId: string,
  condition: Condition | undefined,
  page: PageRequest,
): Promise<Page<MoneyLedgerTx>> {
  const facet = conditionToSql(
    condition,
    columnResolver({ type: s.ledgerEntries.type, direction: s.ledgerEntries.direction, createdAt: s.ledgerEntries.createdAt }, "sqlite"),
  );
  const where = facet ? and(eq(s.ledgerEntries.userId, userId), facet) : eq(s.ledgerEntries.userId, userId);

  const [rows, [counted]] = await Promise.all([
    db
      .select({
        publicId: s.ledgerEntries.id,
        type: s.ledgerEntries.type,
        direction: s.ledgerEntries.direction,
        amount: s.ledgerEntries.amount,
        memo: s.ledgerEntries.memo,
        createdAt: s.ledgerEntries.createdAt,
        orderPublicId: s.orders.id,
        orderDeploymentId: s.orders.deploymentId,
        payMethod: s.payments.method,
        cardBrand: s.payments.cardBrand,
        cardLast4: s.payments.cardLast4,
        providerRef: s.payments.providerRef,
        reference: s.payments.reference,
      })
      .from(s.ledgerEntries)
      .leftJoin(s.orders, eq(s.ledgerEntries.orderId, s.orders.id))
      .leftJoin(s.payments, eq(s.ledgerEntries.paymentId, s.payments.id))
      .where(where)
      .orderBy(desc(s.ledgerEntries.createdAt), sql`${s.ledgerEntries}.rowid desc`)
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(s.ledgerEntries).where(where),
  ]);

  return {
    items: rows.map(({ payMethod, cardBrand, cardLast4, providerRef, reference, ...r }) => ({
      ...r,
      orderPublicId: r.orderPublicId ?? null,
      orderDeploymentId: r.orderDeploymentId ?? null,
      payment: payMethod ? { method: payMethod, cardBrand, cardLast4, providerRef, reference } : null,
    })),
    page: page.page,
    size: page.size,
    total: Number(counted?.count ?? 0),
  };
}

export type CustomerCouponUse = {
  publicId: string;
  code: string | null;
  name: string;
  saved: string;
  orderDeploymentId: string;
  createdAt: number;
};

/** Customer-owned coupon redemptions page, scoped by `userId`. */
export async function myCouponsPage(db: Db, userId: string, page: PageRequest): Promise<Page<CustomerCouponUse>> {
  const where = eq(s.couponRedemptions.userId, userId);
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        publicId: s.couponRedemptions.id,
        code: s.coupons.code,
        kind: s.coupons.kind,
        name: s.coupons.name,
        saved: s.couponRedemptions.amountApplied,
        orderDeploymentId: s.orders.deploymentId,
        createdAt: s.couponRedemptions.createdAt,
      })
      .from(s.couponRedemptions)
      .innerJoin(s.coupons, eq(s.coupons.id, s.couponRedemptions.couponId))
      .innerJoin(s.orders, eq(s.orders.id, s.couponRedemptions.orderId))
      .where(where)
      .orderBy(desc(s.couponRedemptions.createdAt), sql`${s.couponRedemptions}.rowid desc`)
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(s.couponRedemptions).where(where),
  ]);
  return {
    items: rows.map(({ kind, ...r }) => (kind === "rep_daily" ? { ...r, code: null, name: "Staff discount" } : r)),
    page: page.page,
    size: page.size,
    total: Number(counted?.count ?? 0),
  };
}

export async function myCouponTotals(db: Db, userId: string): Promise<{ uses: number; saved: string; lastUsedAt: number | null }> {
  // coupon_redemptions.amount_applied is stored in integer cents (scale 2); aggregate in cents and convert once.
  const [row] = await db
    .select({
      uses: sql<number>`cast(count(*) as integer)`,
      savedCents: sql<number>`cast(coalesce(sum(${s.couponRedemptions.amountApplied}), 0) as integer)`,
      lastUsedAt: sql<number | null>`max(${s.couponRedemptions.createdAt})`,
    })
    .from(s.couponRedemptions)
    .where(eq(s.couponRedemptions.userId, userId));
  return {
    uses: Number(row?.uses ?? 0),
    saved: fromCents(Number(row?.savedCents ?? 0)),
    lastUsedAt: row?.lastUsedAt == null ? null : Number(row.lastUsedAt),
  };
}
