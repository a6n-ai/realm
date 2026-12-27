import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import type { SortState } from "@foundry/design-system/list-sort";
import {
  CUSTOMER_ACTIVITY_ACTION_LABELS,
  categoryForCustomerAction,
  type CustomerActivityAction,
  type CustomerActivityCategory,
} from "@/lib/customer-activity/log-facets";
import { describeActivityActor } from "@/lib/order-activity/order-activity-describe";

export type CustomerActivitySortColumn = "time";

export type CustomerActivityActorKind = "system" | "staff" | "customer";

export type CustomerActivityListRow = {
  publicId: string;
  category: CustomerActivityCategory;
  actionKey: CustomerActivityAction;
  action: string;
  details: string | null;
  createdAt: number;
  customerName: string;
  customerEmail: string;
  customerPublicId: string;
  by: string;
  actorKind: CustomerActivityActorKind;
  source: string | null;
  href: string;
  contextLabel: string;
};


export type Changes = Record<string, unknown> | null;

export const ORDER_ACTIONS = {
  meal_pick: "meal_saved",
  category_swap_applied: "meal_customization_saved",
  category_swap_removed: "meal_customization_saved",
  delivery_address_changed: "delivery_address_changed",
  skipped: "tiffin_held",
  unskipped: "tiffin_restored",
  pool_scheduled: "tiffin_rescheduled",
  paused: "pause_started",
  resumed: "pause_ended",
  cancelled: "subscription_cancelled",
  payment_claimed: "payment_submitted",
} as const;
export const ORDER_TYPES = Object.keys(ORDER_ACTIONS) as (keyof typeof ORDER_ACTIONS)[];

export const ADDRESS_FIELDS = [
  "addressLine",
  "addressUnit",
  "city",
  "postalCode",
  "province",
  "addressTagId",
  "deliveryStrategyId",
] as const;
export const PREFERENCE_FIELDS = ["dietaryNotes", "allergens"] as const;
export const RELEVANT_USER_FIELDS = [...ADDRESS_FIELDS, ...PREFERENCE_FIELDS, "deliveryNotes"] as const;

export function valuesOf(filter: { operator: string; value: unknown }): string[] {
  return filter.operator === "in" ? (filter.value as string[]) : [filter.value as string];
}


function hasAnyKey(changes: Changes, fields: readonly string[]): boolean {
  return changes != null && fields.some((field) => field in changes);
}

function auditActionFor(
  entity: string,
  operation: string,
  changes: Changes,
): CustomerActivityAction {
  if (entity === "customer_addresses") {
    if (operation === "create") return "address_added";
    if (operation === "delete") return "address_removed";
    if (operation === "update" && changes && "isDefault" in changes) {
      return "default_address_changed";
    }
    return "address_updated";
  }
  if (hasAnyKey(changes, ADDRESS_FIELDS)) return "address_preferences_saved";
  if (hasAnyKey(changes, PREFERENCE_FIELDS)) return "dietary_preferences_saved";
  return "delivery_notes_saved";
}

function valueAfter(value: unknown): unknown {
  if (value && typeof value === "object" && "to" in value) {
    return (value as { to: unknown }).to;
  }
  return value;
}

function text(value: unknown): string | null {
  const after = valueAfter(value);
  if (after == null || after === "") return null;
  if (Array.isArray(after)) return after.map(String).join(", ");
  if (typeof after === "object") return null;
  return String(after);
}

function auditDetails(
  action: CustomerActivityAction,
  changes: Changes,
  addressLabel: string | null,
): string | null {
  if (action === "address_removed") return addressLabel;
  if (action === "default_address_changed") {
    return addressLabel ? `${addressLabel} is now the default` : "New default selected";
  }
  if (action === "address_added" || action === "address_updated") {
    const label = text(changes?.label) ?? addressLabel;
    const location = [text(changes?.addressLine), text(changes?.city)].filter(Boolean).join(", ");
    return [label, location].filter(Boolean).join(" · ") || null;
  }

  const labels: Record<string, string> = {
    addressLine: "Address",
    addressUnit: "Unit",
    city: "City",
    postalCode: "Postal code",
    province: "Province",
    addressTagId: "Address tag",
    deliveryStrategyId: "Delivery strategy",
    dietaryNotes: "Dietary notes",
    allergens: "Allergen tags",
    deliveryNotes: "Delivery notes",
  };
  const changed = Object.keys(changes ?? {})
    .filter((field) => field in labels)
    .map((field) => labels[field]);
  return changed.length ? `${changed.join(", ")} updated` : null;
}


/** The order-side row of the activity query, as both stores return it. */
export type OrderActivityRow = {
  publicId: string;
  type: string;
  note: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  createdAt: number;
  customerName: string;
  customerEmail: string;
  customerPublicId: string;
  actorId: unknown;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  source: string | null;
  orderPublicId: string;
  orderDeploymentId: string;
};

/** The audit-side row of the activity query, as both stores return it. */
export type AuditActivityRow = {
  publicId: string;
  entity: string;
  operation: string;
  changes: unknown;
  createdAt: number;
  customerName: string | null;
  customerEmail: string;
  customerPublicId: string;
  actorId: unknown;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
};

/** Merges the two sources into one correctly ordered page. Each source was read to offset + size, which is enough. */
export function shapeActivityPage(
  orderRows: OrderActivityRow[],
  auditRows: AuditActivityRow[],
  page: PageRequest,
  sort: SortState<CustomerActivitySortColumn>,
  total: number,
): Page<CustomerActivityListRow> {
  const rows: CustomerActivityListRow[] = [
    ...orderRows.map((row) => {
      const actionKey = row.type === "note" ? "delivery_address_changed" : ORDER_ACTIONS[row.type as keyof typeof ORDER_ACTIONS];
      const details =
        row.note ??
        (row.fromStatus && row.toStatus ? `${row.fromStatus} → ${row.toStatus}` : null);
      const who = describeActivityActor({
        createdBy: row.actorId == null ? null : true,
        actorName: row.actorName,
        actorEmail: row.actorEmail,
        actorRole: row.actorRole,
      });
      return {
        publicId: `order:${row.publicId}`,
        category: categoryForCustomerAction(actionKey),
        actionKey,
        action: CUSTOMER_ACTIVITY_ACTION_LABELS[actionKey],
        details,
        createdAt: row.createdAt,
        customerName: row.customerName,
        customerEmail: row.customerEmail,
        customerPublicId: row.customerPublicId,
        by: who.label,
        actorKind: who.kind,
        source: row.source,
        href: `/dashboard/orders/${row.orderPublicId}`,
        contextLabel: row.orderDeploymentId,
      };
    }),
    ...auditRows.map((row) => {
      const changes = row.changes as Changes;
      const actionKey = auditActionFor(row.entity, row.operation, changes);
      const who = describeActivityActor({
        createdBy: row.actorId == null ? null : true,
        actorName: row.actorName,
        actorEmail: row.actorEmail,
        actorRole: row.actorRole,
      });
      return {
        publicId: `audit:${row.publicId}`,
        category: categoryForCustomerAction(actionKey),
        actionKey,
        action: CUSTOMER_ACTIVITY_ACTION_LABELS[actionKey],
        details: auditDetails(actionKey, changes, null),
        createdAt: row.createdAt,
        customerName: row.customerName ?? row.customerEmail,
        customerEmail: row.customerEmail,
        customerPublicId: row.customerPublicId,
        by: who.label,
        actorKind: who.kind,
        source: null,
        href: `/dashboard/customers/${row.customerPublicId}`,
        contextLabel: "Customer profile",
      };
    }),
  ].sort((a, b) => {
    const byTime = a.createdAt - b.createdAt;
    const ordered = byTime || a.publicId.localeCompare(b.publicId);
    return sort.dir === "asc" ? ordered : -ordered;
  });

  const start = pageOffset(page.page, page.size);
  return {
    items: rows.slice(start, start + page.size),
    page: page.page,
    size: page.size,
    total,
  };
}
