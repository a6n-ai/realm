import { isStaffRole } from "@/lib/roles";
export type OrderActivityLike = {
  type: string;
  note: string | null;
  fromStatus: string | null;
  toStatus: string | null;
};

export function describeActivity(a: OrderActivityLike): string {
  switch (a.type) {
    case "created":
      return "Order created";
    case "activated":
      return "Activated";
    case "paused":
      return "Paused";
    case "resumed":
      return "Resumed";
    case "cancelled":
      return "Cancelled";
    case "status_change":
      return `Status: ${a.fromStatus ?? "?"} → ${a.toStatus ?? "?"}`;
    case "skipped":
      return "Delivery skipped";
    case "unskipped":
      return "Delivery un-skipped";
    case "delivery_address_changed":
      return a.note ?? "Delivery address changed";
    case "pool_scheduled":
      return "Pooled tiffin scheduled";
    case "meal_pick":
      return a.note ? `Meal pick — ${a.note}` : "Meal pick updated";
    case "note":
      return a.note ? `Note — ${a.note}` : "Note added";
    case "payment_claimed":
      return a.note ? `Payment submitted — ${a.note}` : "Payment submitted";
    case "payment_verified":
      return a.note ? `Payment verified — ${a.note}` : "Payment verified";
    case "payment_rejected":
      return a.note ? `Payment rejected — ${a.note}` : "Payment rejected";
    case "payment_failed":
      return a.note ? `Payment failed - ${a.note}` : "Payment failed";
    case "payment_refunded":
      return a.note ? `Payment refunded - ${a.note}` : "Payment refunded";
    case "payment_disputed":
      return a.note ? `Payment disputed - ${a.note}` : "Payment disputed";
    case "route_pushed":
      return a.note ? `Route — ${a.note}` : "Sent to route planning";
    case "route_completed":
      return a.note ? `Route completed — ${a.note}` : "Route completed";
    case "category_swap_applied":
      return a.note ? `Category swap applied — ${a.note}` : "Category swap applied";
    case "category_swap_removed":
      return a.note ? `Category swap removed — ${a.note}` : "Category swap removed";
    case "complimentary_granted":
      return a.note ?? "Free tiffin given";
    default:
      return a.note ?? a.type.replaceAll("_", " ");
  }
}

/** Shown beside the actor when the change did not come through the website. */
export const describeActivityVia = (source: string | null | undefined): string | null => (source === "whatsapp" ? "via WhatsApp" : null);

export function describeActivityActor(a: {
  createdBy: bigint | true | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
}): { label: string; kind: "system" | "staff" | "customer" } {
  if (a.createdBy == null) return { label: "System", kind: "system" };
  const label = a.actorName?.trim() || a.actorEmail || "Unknown user";
  if (isStaffRole(a.actorRole)) {
    return { label, kind: "staff" };
  }
  return { label, kind: "customer" };
}
