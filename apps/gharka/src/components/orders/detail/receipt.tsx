import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { OrderMoney } from "../../../lib/payments/service";
import { formatAed } from "../../../lib/plan-builder";
import { dateTime, methodLabel } from "../../payments/format";
import { shortDate } from "../format";
import type { OrderData } from "./parts";

/** Hidden on screen. Printing the order page prints this alone, and "Save as PDF" makes the download. */
export function Receipt({ data, money }: { data: OrderData; money: OrderMoney }) {
  // The portal target exists only in the browser, and the first browser render must match the server's.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  const o = data.order;
  const paid = money.payments.filter((p) => p.status === "paid");
  const refunded = paid.reduce((n, p) => n + p.refundedAed, 0);
  const lines: [string, string][] = [
    ["Order total", formatAed(money.totalAed)],
    ["Total paid", formatAed(money.paidAed)],
    ...(refunded > 0 ? [["Refunded", formatAed(refunded)] as [string, string]] : []),
    ["Balance due", formatAed(money.outstandingAed)],
  ];
  return createPortal(
    <div className="print-receipt">
      <h1>Gharka · Receipt</h1>
      <p>
        Order {o.id} · issued {shortDate(data.today)}
      </p>
      <h2>Billed to</h2>
      <p>{o.customerName}</p>
      <p>{o.addressText}</p>
      <h2>Plan</h2>
      <p>
        {o.planName} · {o.days} {o.days === 1 ? "day" : "days"} from {shortDate(o.startDate)}
      </p>
      <h2>Payments</h2>
      {paid.length === 0 ? <p>No payments received.</p> : null}
      {paid.map((p) => (
        <p key={p.id} className="print-receipt-line">
          <span>
            {dateTime.format(p.paidAt ?? p.createdAt)} · {methodLabel(p.method)}
            {p.reference ? ` · ${p.reference}` : ""}
          </span>
          <span>{formatAed(p.amountAed)}</span>
        </p>
      ))}
      <h2>Summary</h2>
      {lines.map(([label, value]) => (
        <p key={label} className="print-receipt-line">
          <span>{label}</span>
          <span>{value}</span>
        </p>
      ))}
    </div>,
    document.body,
  );
}
