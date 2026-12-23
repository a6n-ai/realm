import type { PaymentHeldRow } from "./drivers.pure";
import { normalisePhone } from "./push.pure";
import { reconcileReason, type LedgerAction, type OptimoSide, type OurSide, type ReasonGroup } from "./reconcile-reason";

export type LedgerOurRow = {
  deliveryPublicId: string;
  customerName: string;
  phone: string | null;
  orderId: string;
  tiffinUnits: number;
  ourStatus: string;
  side: OurSide;
  coverage?: string | null;
};

export type LedgerOptimoRow = {
  id: string;
  orderNo: string | null;
  phone: string;
  driver: string | null;
  stopNumber: number | null;
  status: NonNullable<OptimoSide>["status"];
};

export type LedgerRow = {
  key: string;
  deliveryPublicId: string | null;
  optimoOrderNo: string | null;
  customerName: string;
  phone: string | null;
  orderId: string | null;
  tiffinUnits: number | null;
  ourStatus: string | null;
  optimoStatus: string | null;
  driver: string | null;
  stopNumber: number | null;
  group: ReasonGroup;
  reason: string;
  action?: LedgerAction;
  onLabels: boolean;
  coverage?: string | null;
};

export type DayLedger = {
  date: string;
  rows: LedgerRow[];
  labelsCount: number;
  counts: Record<ReasonGroup, number>;
};

const PAYMENT_TEXT: Record<string, string> = {
  pending_verification: "Not sent — payment needs verification",
};

export function assembleLedger(input: {
  date: string;
  ours: LedgerOurRow[];
  paymentHeld: PaymentHeldRow[];
  optimo: LedgerOptimoRow[];
  /** OptimoRoute orderNos that are one of our delivery publicIds (any date or status) but not scheduled here. */
  knownStale?: { orderNo: string; customerName: string }[];
}): DayLedger {
  const staleNos = new Set((input.knownStale ?? []).map((k) => k.orderNo));
  const byOrderNo = new Map(input.optimo.filter((o) => o.orderNo).map((o) => [o.orderNo!, o]));
  const ourIds = new Set(input.ours.map((o) => o.deliveryPublicId));
  const claimed = new Set<string>();
  for (const o of input.ours) {
    const hit = byOrderNo.get(o.deliveryPublicId);
    if (hit) claimed.add(hit.id);
  }
  // Phone fallback only over stops nobody claimed by orderNo and that are not one of our ids.
  const byPhone = new Map<string, LedgerOptimoRow[]>();
  for (const o of input.optimo) {
    if (claimed.has(o.id) || (o.orderNo && (ourIds.has(o.orderNo) || staleNos.has(o.orderNo))) || !o.phone) continue;
    byPhone.set(o.phone, [...(byPhone.get(o.phone) ?? []), o]);
  }

  // Phone fallback is strictly 1:1: one unclaimed stop and one of our orderNo-unmatched rows.
  const ourUnmatchedByPhone = new Map<string, number>();
  for (const o of input.ours) {
    const p = normalisePhone(o.phone);
    if (p && !byOrderNo.has(o.deliveryPublicId)) ourUnmatchedByPhone.set(p, (ourUnmatchedByPhone.get(p) ?? 0) + 1);
  }

  const rows: LedgerRow[] = [];
  for (const o of input.ours) {
    let stop = byOrderNo.get(o.deliveryPublicId) ?? null;
    let matchedBy: "orderNo" | "phone" = "orderNo";
    const phone = normalisePhone(o.phone);
    if (!stop && phone) {
      const candidates = byPhone.get(phone) ?? [];
      if (candidates.length === 1 && ourUnmatchedByPhone.get(phone) === 1) {
        stop = candidates[0]!;
        matchedBy = "phone";
        claimed.add(stop.id);
      } else if (candidates.length > 0) {
        for (const c of candidates) claimed.add(c.id);
        // Past day: only an owed row needs a dispatcher; the rest read as if no stop matched.
        if (o.side.missed === false) {
          rows.push(row(o, null, reconcileReason(o.side, null)));
          continue;
        }
        rows.push(row(o, null, { group: "needs_action", text: "Several OptimoRoute stops share this phone", action: "review" }));
        continue;
      }
    }
    const optimoSide: OptimoSide = stop
      ? { status: stop.status, driver: stop.driver, stopNumber: stop.stopNumber, matchedBy }
      : null;
    rows.push(row(o, stop, reconcileReason(o.side, optimoSide)));
  }

  for (const h of input.paymentHeld) {
    rows.push({
      key: `held:${h.deliveryPublicId}`,
      deliveryPublicId: h.deliveryPublicId,
      optimoOrderNo: null,
      customerName: h.customerName,
      phone: h.phone,
      orderId: null,
      tiffinUnits: null,
      ourStatus: "Payment not confirmed",
      optimoStatus: null,
      driver: null,
      stopNumber: null,
      group: "needs_action",
      reason: PAYMENT_TEXT[h.paymentStatus] ?? "Not sent — awaiting payment",
      onLabels: false,
    });
  }

  for (const k of input.knownStale ?? []) {
    const stop = byOrderNo.get(k.orderNo);
    rows.push({
      key: `stale:${k.orderNo}`,
      deliveryPublicId: k.orderNo,
      optimoOrderNo: k.orderNo,
      customerName: k.customerName,
      phone: null,
      orderId: null,
      tiffinUnits: null,
      ourStatus: null,
      optimoStatus: stop?.status ?? null,
      driver: stop?.driver ?? null,
      stopNumber: stop?.stopNumber ?? null,
      group: "cleanup",
      reason: "Stale — on OptimoRoute but not scheduled here",
      action: "remove",
      onLabels: false,
    });
  }

  for (const o of input.optimo) {
    if (claimed.has(o.id) || (o.orderNo && (ourIds.has(o.orderNo) || staleNos.has(o.orderNo)))) continue;
    rows.push({
      key: `opt:${o.id}`,
      deliveryPublicId: null,
      optimoOrderNo: o.orderNo,
      customerName: o.orderNo ?? o.id,
      phone: null,
      orderId: null,
      tiffinUnits: null,
      ourStatus: null,
      optimoStatus: o.status,
      driver: o.driver,
      stopNumber: o.stopNumber,
      group: "not_ours",
      reason: "Not one of our deliveries for this date",
      onLabels: false,
    });
  }

  const counts: Record<ReasonGroup, number> = { on_route: 0, done: 0, needs_action: 0, cleanup: 0, not_today: 0, not_ours: 0 };
  for (const r of rows) counts[r.group] += 1;
  return { date: input.date, rows, labelsCount: rows.filter((r) => r.onLabels).length, counts };

  function row(o: LedgerOurRow, stop: LedgerOptimoRow | null, reason: { group: ReasonGroup; text: string; action?: LedgerAction }): LedgerRow {
    return {
      key: `ours:${o.deliveryPublicId}`,
      deliveryPublicId: o.deliveryPublicId,
      optimoOrderNo: stop?.orderNo ?? null,
      customerName: o.customerName,
      phone: o.phone,
      orderId: o.orderId,
      tiffinUnits: o.tiffinUnits,
      ourStatus: o.ourStatus,
      optimoStatus: stop?.status ?? null,
      driver: stop?.driver ?? null,
      stopNumber: stop?.stopNumber ?? null,
      group: reason.group,
      reason: reason.text,
      ...(reason.action ? { action: reason.action } : {}),
      onLabels: o.side.status === "scheduled",
      coverage: o.coverage ?? null,
    };
  }
}

