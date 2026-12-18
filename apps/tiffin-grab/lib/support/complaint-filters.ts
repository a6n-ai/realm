import { and, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { deliveryZones, mealSizes, orders, plans, tickets } from "@/db/schema";
import { orgScope } from "@/lib/tenant/org-scope.d1";
import { type AnalyticsScope } from "@/lib/analytics/scope-types";
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_PARAMS,
  NON_COMPLAINT_CATEGORIES,
  NOT_LINKED,
  STATUS_OPTIONS,
  complaintHref,
  parseComplaintFilters,
  scopeToComplaintFilters,
  type ComplaintFilters,
  type ComplaintSearchParams,
} from "./complaint-filters.pure";

export {
  COMPLAINT_CATEGORIES,
  COMPLAINT_PARAMS,
  NON_COMPLAINT_CATEGORIES,
  NOT_LINKED,
  STATUS_OPTIONS,
  complaintHref,
  parseComplaintFilters,
  scopeToComplaintFilters,
  type ComplaintFilters,
  type ComplaintSearchParams,
};

/**
 * Client scope for tickets, through the linked order's own organization_id. A ticket with no
 * order has no client, so it counts only when the viewer sees every client.
 */
export const ticketOrgWhere = (orgIds: AnalyticsScope["orgIds"]) => orgScope(orders.organizationId, orgIds);

/** "New" is not a stored status: it is an open ticket nobody on staff has answered. */
export const NO_STAFF_REPLY = sql`not exists (
  select 1 from ticket_messages m
  where m.ticket_id = ${tickets.id} and m.author_type = 'staff'
)`;

export const IS_NEW = and(eq(tickets.status, "open"), NO_STAFF_REPLY)!;

function statusCondition(statuses: string[]): SQL | undefined {
  if (statuses.length === 0) return undefined;
  const stored = statuses.filter((s) => s !== "new");
  const parts: (SQL | undefined)[] = [];
  if (stored.length) parts.push(inArray(tickets.status, stored as never));
  if (statuses.includes("new")) parts.push(IS_NEW);
  return parts.length === 1 ? parts[0] : or(...(parts as SQL[]));
}

function linkedCondition(values: string[], column: AnyPgColumn): SQL | undefined {
  if (values.length === 0) return undefined;
  const real = values.filter((v) => v !== NOT_LINKED);
  const parts: SQL[] = [];
  if (real.length) parts.push(inArray(column as never, real as never));
  if (values.includes(NOT_LINKED)) parts.push(isNull(tickets.orderId));
  return parts.length === 1 ? parts[0] : or(...parts);
}

/**
 * Every complaint query funnels through this, so a chart, a KPI and the ticket list it links to agree on scope.
 * `complaintsOnly` drops Feedback; the category breakdown passes false.
 */
export function complaintWhere(
  f: ComplaintFilters,
  opts: { complaintsOnly?: boolean } = {},
): SQL | undefined {
  const parts: (SQL | undefined)[] = [];
  if (f.from != null) parts.push(gte(tickets.createdAt, f.from));
  if (f.to != null) parts.push(lte(tickets.createdAt, f.to));
  if (f.categories.length) parts.push(inArray(tickets.category, f.categories as never));
  else if (opts.complaintsOnly) parts.push(inArray(tickets.category, COMPLAINT_CATEGORIES as never));
  if (f.subcategories.length) parts.push(inArray(tickets.subcategory, f.subcategories));
  parts.push(statusCondition(f.statuses));
  if (f.priorities.length) parts.push(inArray(tickets.priority, f.priorities as never));
  parts.push(linkedCondition(f.plans, plans.key));
  parts.push(linkedCondition(f.mealSizes, mealSizes.key));
  parts.push(linkedCondition(f.zones, deliveryZones.name));
  const defined = parts.filter((p): p is SQL => p != null);
  return defined.length ? and(...defined) : undefined;
}
