import { Badge } from "@foundry/ui/admin/badge";
import { fromIso } from "../../lib/plan-builder";

export const shortDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(fromIso(iso)) : "—";

/** Running, upcoming, ended or cancelled, as the list tabs define them. */
export function OrderStatus({ status, awaitsPayment, startDate, lastDate, today }: { status: string; awaitsPayment: boolean; startDate: string; lastDate: string | null; today: string }) {
  if (status === "cancelled") return <Badge variant="destructive">Cancelled</Badge>;
  if (status === "pending") return <Badge variant="outline">{awaitsPayment ? "Waiting for payment" : "To approve"}</Badge>;
  if (startDate > today) return <Badge variant="outline">Upcoming</Badge>;
  if (lastDate && lastDate < today) return <Badge variant="secondary">Ended</Badge>;
  return <Badge>Active</Badge>;
}

export function PaymentStatus({ status }: { status: string }) {
  if (status === "paid") return <Badge variant="secondary">Paid</Badge>;
  if (status === "partial") return <Badge variant="outline">Part paid</Badge>;
  if (status === "refunded") return <Badge variant="outline">Refunded</Badge>;
  return <Badge variant="outline">Unpaid</Badge>;
}
