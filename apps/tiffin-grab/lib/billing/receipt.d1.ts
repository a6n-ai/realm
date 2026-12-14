import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { payPageLines, type Line } from "@/lib/billing/pay-lines";
import { paymentMethodDisplay } from "@/lib/billing/payment-labels";
import { BRANDS, siteForPlanType, type Brand } from "@/lib/brand";
import { formatAddressLine } from "@/lib/catalog/address-line";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { isWordpressImport } from "@/lib/orders/wordpress-import";
import { CAPTURED, inStatuses, PAID, UNPAID } from "@/lib/payments/status";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { round2 } from "@foundry/commons/util/money";
import { and, asc, eq, sql } from "drizzle-orm";

export type ReceiptPayment = {
  date: number;
  method: string;
  card: boolean;
  /** Stripe PaymentIntent id or the customer's e-Transfer reference. */
  reference: string | null;
  /** What was charged, card fee included. */
  amount: number;
  cardFee: number;
  refunded: number;
  status: "paid" | "pending" | "refunded";
};

export type Receipt = {
  orderPublicId: string;
  code: string;
  orderedAt: number;
  issuedAt: number;
  currency: string;
  timezone: string;
  business: { name: string; address: string | null; brand?: Brand };
  customer: { name: string; email: string | null; address: string };
  /** `tiffins` is the plan's unit count: meals when `unit` is "meal". */
  plan: { title: string; startDate: string; lastDate: string | null; weeks: number; tiffins: number; unit: "tiffin" | "meal" };
  lines: Line[];
  taxLines: Line[];
  /** orders.total: paid mid-plan add-ons are already folded into it and into the lines. */
  orderTotal: number;
  payments: ReceiptPayment[];
  cardFees: number;
  paid: number;
  refunded: number;
  balanceDue: number;
};

export const planCountLabel = (plan: { tiffins: number; unit: "tiffin" | "meal" }) => `${plan.tiffins} ${plan.unit}${plan.tiffins === 1 ? "" : "s"}`;

/** The order's receipt, or null when it doesn't exist (or sits outside `visible`). Callers do the access check. */
export async function loadReceipt(
  db: Db,
  orderPublicId: string,
  opts: { now?: number; visible?: Visible } = {},
): Promise<Receipt | null> {
  const now = opts.now ?? Date.now();
  const visible = opts.visible ?? "all";
  if (noVisibleOrgs(visible)) return null;

  const [o] = await db
    .select({
      id: s.orders.id,
      publicId: s.orders.id,
      code: s.orders.deploymentId,
      createdAt: s.orders.createdAt,
      total: s.orders.total,
      status: s.orders.status,
      snapshot: s.orders.pricingSnapshot,
      startDate: s.orders.startDate,
      weeks: s.orders.durationWeeks,
      tiffins: s.orders.tiffinCount,
      ordering: s.orders.ordering,
      fullName: s.orders.fullName,
      addressLine: s.orders.addressLine,
      addressUnit: s.orders.addressUnit,
      city: s.orders.city,
      postalCode: s.orders.postalCode,
      email: s.users.email,
      mealSize: s.mealSizes.name,
      plan: s.plans.name,
      planType: s.plans.planType,
    })
    .from(s.orders)
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .leftJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(eq(s.orders.id, orderPublicId), orgScope(s.orders.organizationId, visible)))
    .limit(1);
  if (!o) return null;

  const [[last], pays, { currency, timezone }, address, refundRows] = await Promise.all([
    db.select({ d: sql<string | null>`max(${s.deliveries.deliveryDate})` }).from(s.deliveries).where(eq(s.deliveries.orderId, o.id)),
    db
      .select({
        status: s.payments.status,
        method: s.payments.method,
        amount: s.payments.amount,
        surcharge: s.payments.surchargeAmount,
        cardBrand: s.payments.cardBrand,
        cardLast4: s.payments.cardLast4,
        providerRef: s.payments.providerRef,
        reference: s.payments.reference,
        capturedAt: s.payments.capturedAt,
        createdAt: s.payments.createdAt,
        id: s.payments.id,
      })
      .from(s.payments)
      .where(eq(s.payments.orderId, o.id))
      .orderBy(asc(s.payments.createdAt), sql`${s.payments}.rowid asc`),
    getAppSettingsD1(db, now),
    getBrandOrganizationAddress(db),
    db
      .select({ paymentId: s.ledgerEntries.paymentId, amount: sql<number>`sum(${s.ledgerEntries.amount})` })
      .from(s.ledgerEntries)
      .where(and(eq(s.ledgerEntries.orderId, o.id), eq(s.ledgerEntries.type, "refund")))
      .groupBy(s.ledgerEntries.paymentId),
  ]);
  const ledgerRefund = new Map(refundRows.map((r) => [r.paymentId, round2(Number(r.amount) / 100)]));

  const snap = o.snapshot as { lineItems?: unknown } | null;
  const order = snap?.lineItems
    ? payPageLines({ amount: o.total, addonRequest: null }, { pricingSnapshot: o.snapshot })
    : { lines: [{ label: `${o.mealSize} plan`, amount: Number(o.total) }], taxLines: [], total: Number(o.total) };

  const kept = pays.filter((p) => !inStatuses(UNPAID, p.status));
  const receiptPayments: ReceiptPayment[] = kept.map((p) => {
    const cardFee = p.method === "stripe" ? Number(p.surcharge) : 0;
    const amount = round2(Number(p.amount) + cardFee);
    const refunded = ledgerRefund.get(p.id) ?? (p.status === "refunded" ? amount : 0);
    return {
      date: p.capturedAt ?? p.createdAt,
      method: paymentMethodDisplay(p),
      card: p.method === "stripe",
      reference: p.method === "stripe" ? p.providerRef : p.reference,
      amount,
      cardFee,
      refunded: round2(refunded),
      status: inStatuses(PAID, p.status) ? "paid" : p.status === "refunded" ? "refunded" : "pending",
    };
  });
  if (isWordpressImport({ deploymentId: o.code }) && !kept.some((p) => inStatuses(CAPTURED, p.status))) {
    receiptPayments.unshift({ date: o.createdAt, method: "Paid on our previous website", card: false, reference: null, amount: Number(o.total), cardFee: 0, refunded: 0, status: "paid" });
  }

  const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));
  const received = receiptPayments.filter((p) => p.status !== "pending");
  const covered = sum(received.map((p) => p.amount - p.cardFee));

  return {
    orderPublicId: o.publicId,
    code: o.code,
    orderedAt: o.createdAt,
    issuedAt: now,
    currency,
    timezone,
    business: { name: BRANDS[siteForPlanType(o.planType)].name, address, brand: siteForPlanType(o.planType) },
    customer: {
      name: o.fullName,
      email: o.email,
      address: formatAddressLine(o),
    },
    plan: { title: `${o.mealSize} · ${o.plan}`, startDate: o.startDate, lastDate: last?.d ?? null, weeks: o.weeks, tiffins: o.tiffins, unit: isQuantityOrder(o) ? "meal" : "tiffin" },
    lines: order.lines,
    taxLines: order.taxLines,
    orderTotal: order.total,
    payments: receiptPayments,
    cardFees: sum(received.map((p) => p.cardFee)),
    paid: sum(received.map((p) => p.amount)),
    refunded: sum(receiptPayments.map((p) => p.refunded)),
    balanceDue: o.status === "cancelled" ? 0 : Math.max(0, round2(order.total - covered)),
  };
}
