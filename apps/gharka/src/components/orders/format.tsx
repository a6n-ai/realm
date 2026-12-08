import { Badge } from "@foundry/ui/badge";
import { fromIso, MEAL_OPTIONS } from "../../lib/plan-builder";

const TIER = { S: "Small", M: "Medium", L: "Large" } as const;
export const tierLabel = (t: string) => TIER[t as keyof typeof TIER] ?? t;
export const mealsLabel = (m: string) => MEAL_OPTIONS.find((o) => o.id === m)?.short ?? m;
export const shortDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(fromIso(iso)) : "—";
export const aedText = (n: number) => `AED ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** Running, upcoming, ended or cancelled, as the list tabs define them. */
export function OrderStatus({ status, startDate, lastDate, today }: { status: string; startDate: string; lastDate: string | null; today: string }) {
  if (status === "cancelled") return <Badge variant="destructive">Cancelled</Badge>;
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
