import type { FacetDef } from "@foundry/design-system";

/**
 * Splits address and moved-tiffin actions out of "deliveries" so staff can see who changed them. No `@/db/schema`
 * imports: a client component renders the list.
 */
export const LOG_ACTIVITY_CATEGORY_TYPES = {
  meals: ["meal_pick", "category_swap_applied", "category_swap_removed"],
  address: ["delivery_address_changed"],
  tiffins: ["skipped", "unskipped", "pool_scheduled", "complimentary_granted"],
  routes: ["route_pushed", "route_completed"],
  lifecycle: ["created", "activated", "paused", "resumed", "cancelled", "status_change"],
  payments: ["payment_claimed", "payment_verified", "payment_rejected", "payment_failed", "payment_refunded", "payment_disputed"],
  notes: ["note"],
} as const;

export type LogActivityCategory = keyof typeof LOG_ACTIVITY_CATEGORY_TYPES;

/**
 * What the cross-order log hides from a viewer without finance:read. Payment flows also write the method and reference as free-text
 * "note" rows, so notes go too. A dedicated payment note type would let operational notes stay visible; until then the log errs closed.
 */
export const FINANCE_HIDDEN_LOG_TYPES: readonly string[] = [...LOG_ACTIVITY_CATEGORY_TYPES.payments, "note"];

/** Payment rows carry the method and reference in `note`, so viewers without finance:read get none of them. */
export function withoutPaymentActivity<T extends { type: string }>(rows: T[], canFinance: boolean): T[] {
  if (canFinance) return rows;
  const payments: readonly string[] = LOG_ACTIVITY_CATEGORY_TYPES.payments;
  return rows.filter((r) => !payments.includes(r.type));
}

const CATEGORY_LABELS: Record<LogActivityCategory, string> = {
  meals: "Meals",
  address: "Address",
  tiffins: "Tiffins",
  routes: "Routes",
  lifecycle: "Lifecycle",
  payments: "Payments",
  notes: "Notes",
};

/** Every `order_activity_type` value — keep in sync with the pg enum. */
export const ACTIVITY_TYPE_VALUES = [
  "created",
  "status_change",
  "paused",
  "resumed",
  "cancelled",
  "activated",
  "meal_pick",
  "note",
  "skipped",
  "unskipped",
  "delivery_address_changed",
  "pool_scheduled",
  "payment_claimed",
  "payment_verified",
  "payment_rejected",
  "route_pushed",
  "route_completed",
  "category_swap_applied",
  "category_swap_removed",
  "complimentary_granted",
  "payment_failed",
  "payment_refunded",
  "payment_disputed",
] as const;

export type ActivityTypeValue = (typeof ACTIVITY_TYPE_VALUES)[number];

export const ACTIVITY_TYPE_LABELS: Record<ActivityTypeValue, string> = {
  created: "Order created",
  status_change: "Status change",
  paused: "Paused",
  resumed: "Resumed",
  cancelled: "Cancelled",
  activated: "Activated",
  meal_pick: "Meal pick",
  note: "Note",
  skipped: "Skipped / held",
  unskipped: "Un-skipped",
  delivery_address_changed: "Address changed",
  pool_scheduled: "Moved / scheduled tiffin",
  payment_claimed: "Payment submitted",
  payment_verified: "Payment verified",
  payment_rejected: "Payment rejected",
  route_pushed: "Sent to route",
  route_completed: "Route completed",
  category_swap_applied: "Category swap applied",
  category_swap_removed: "Category swap removed",
  complimentary_granted: "Free tiffin given",
  payment_failed: "Payment failed",
  payment_refunded: "Payment refunded",
  payment_disputed: "Payment disputed",
};

export const SETTINGS_ACTIVITY_FACETS: FacetDef[] = [
  {
    kind: "pills",
    field: "category",
    label: "Type",
    options: (Object.keys(LOG_ACTIVITY_CATEGORY_TYPES) as LogActivityCategory[]).map((c) => ({
      value: c,
      label: CATEGORY_LABELS[c],
    })),
  },
  {
    kind: "multi",
    field: "type",
    label: "Action",
    options: ACTIVITY_TYPE_VALUES.map((t) => ({
      value: t,
      label: ACTIVITY_TYPE_LABELS[t],
    })),
  },
  {
    kind: "pills",
    field: "actorKind",
    label: "By",
    options: [
      { value: "staff", label: "Staff" },
      { value: "customer", label: "Customer" },
      { value: "system", label: "System" },
    ],
  },
  { kind: "dateRange", field: "createdAt", label: "When" },
  {
    kind: "search",
    fields: ["customerName", "actorName", "actorEmail", "note", "orderPublicId"],
  },
];
