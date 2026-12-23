import type { CouponFormValues } from "@/app/(dashboard)/dashboard/discounts/coupons/coupon-form";
import { canEditDiscounts } from "@/lib/discounts/can-edit";
import { getAppClock } from "@/lib/services/app-settings.service";
import { couponsService } from "@/lib/services/discounts.service";
import { ledgerService } from "@/lib/services/ledger.service";
import { paymentsService } from "@/lib/services/payments.service";
import { toZonedLocal } from "@/lib/sessions/timezone";
import { notFound } from "@/lib/web/navigation";

const methods = async () => (await paymentsService.enabledRails()).map((m) => ({ id: m.id, label: m.label }));

export async function couponsPageData() {
  const [rows, canEdit, { timezone }] = await Promise.all([couponsService.listAll(), canEditDiscounts(), getAppClock()]);
  const coupons = rows.map((c) => ({
    publicId: c.publicId,
    code: c.code,
    name: c.name,
    percentOff: c.percentOff,
    amountOff: c.amountOff,
    maxRedemptions: c.maxRedemptions,
    redemptionCount: c.redemptionCount,
    startsAt: c.startsAt,
    expiresAt: c.expiresAt,
    active: c.active,
  }));
  return { coupons, canEdit, timeZone: timezone, now: Date.now() };
}

export async function newCouponPageData() {
  const [rails, { timezone }] = await Promise.all([methods(), getAppClock()]);
  return { methods: rails, timeZone: timezone };
}

export async function editCouponPageData(id: string) {
  const [row, rails, { timezone }] = await Promise.all([couponsService.read(id).catch(() => null), methods(), getAppClock()]);
  if (!row) notFound();
  const local = (ms: number | null) => (ms == null ? "" : toZonedLocal(new Date(ms), timezone));
  const blank = (n: number | null) => (n == null ? "" : String(n));
  const initial: CouponFormValues = {
    code: row.code,
    name: row.name,
    valueKind: row.percentOff != null ? "percent" : "amount",
    value: String(Number(row.percentOff ?? row.amountOff ?? 0)),
    minSubtotal: row.minSubtotal == null ? "" : String(Number(row.minSubtotal)),
    maxRedemptions: blank(row.maxRedemptions),
    maxPerUser: blank(row.maxPerUser),
    allowedPaymentMethods: row.allowedPaymentMethods,
    startsAt: local(row.startsAt),
    expiresAt: local(row.expiresAt),
    stackable: row.stackable,
    active: row.active,
    redemptionCount: row.redemptionCount,
  };
  return { title: row.code, publicId: row.publicId, initial, methods: rails, timeZone: timezone };
}

export async function discountLogsPageData() {
  const [rows, { timezone }] = await Promise.all([ledgerService.listRecent(100, "discount"), getAppClock()]);
  const logs = rows.map((r) => ({
    publicId: r.publicId,
    createdAt: r.createdAt,
    customerName: r.customerName,
    customerEmail: r.customerEmail,
    memo: r.memo,
    amount: r.amount,
    currency: r.currency,
  }));
  return { rows: logs, timeZone: timezone };
}
