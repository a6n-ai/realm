import { round2 } from "@foundry/commons/util/money";
import { and, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { ratePct } from "@/lib/money";
import { isCustomerRole } from "@/lib/roles";
import { orgScope } from "@/lib/tenant/org-scope.d1";

import { leadWhere as scopedLeadWhere } from "./leads.service.d1";
import { revenueBy } from "./metrics/money.d1";
import { dateWhere, facetsWhere, intCount, noOrgs, ordersScope } from "./metrics/scope.d1";
import { activityScopeWhere, renewalsDueSql, renewedSql } from "./round-metrics.d1";

const leadWhere = (scope: AnalyticsScope) => and(isNotNull(s.inquiries.currentOwner), scopedLeadWhere(scope));

const countWhere = (cond: SQL) =>
  sql<number>`cast(coalesce(sum(case when ${cond} then 1 else 0 end), 0) as integer)`;

// A ticket's client and plan / size / zone come from the order it is about, so a ticket with no
// order matches only when no client or facet narrows the view.
function ticketScope(scope: AnalyticsScope): SQL | undefined {
  const orderScope = ordersScope(scope);
  return orderScope ? sql`${s.tickets.orderId} in (select ${s.orders.id} from ${s.orders} where ${orderScope})` : undefined;
}

// Coupons have their own nullable organization_id (null = shared, so only All clients counts it) and
// no plan / size / zone, so a facet keeps the coupons redeemed on an in-scope order.
function couponScope(scope: AnalyticsScope): SQL | undefined {
  const parts: SQL[] = [];
  const org = orgScope(s.coupons.organizationId, scope.orgIds);
  if (org) parts.push(org);
  const facets = facetsWhere(scope);
  if (facets) {
    parts.push(sql`exists (
      select 1 from ${s.couponRedemptions} inner join ${s.orders} on ${s.orders.id} = ${s.couponRedemptions.orderId}
      where ${s.couponRedemptions.couponId} = ${s.coupons.id} and ${facets}
    )`);
  }
  return parts.length ? and(...parts) : undefined;
}

// No staff table: reps are `users` referenced as owner on leads, tickets and coupons, merged here by user id.
export async function getEmployeeRollup(db: Db, scope: AnalyticsScope): Promise<EmployeeRollup> {
  if (noOrgs(scope)) return { rows: [], unassignedRevenue: 0 };
  const window = { fromMs: scope.fromMs, toMs: scope.toMs };
  const [leadRows, ticketRows, couponRows, staff, ownedRows, renewalRows, revenueRows, actionRows] = await Promise.all([
    db
      .select({
        owner: s.inquiries.currentOwner,
        worked: intCount,
        converted: countWhere(eq(s.inquiries.stage, "converted")),
      })
      .from(s.inquiries)
      .where(leadWhere(scope))
      .groupBy(s.inquiries.currentOwner),
    db
      .select({
        owner: s.tickets.currentOwner,
        resolved: intCount,
        avgMs: sql<number | null>`avg(case when ${s.tickets.closedAt} is not null then ${s.tickets.closedAt} - ${s.tickets.createdAt} end)`,
      })
      .from(s.tickets)
      .where(
        and(
          isNotNull(s.tickets.currentOwner),
          inArray(s.tickets.status, ["resolved", "closed"]),
          dateWhere(s.tickets.closedAt, window),
          ticketScope(scope),
        ),
      )
      .groupBy(s.tickets.currentOwner),
    db
      .select({ owner: s.coupons.ownerUserId, n: intCount })
      .from(s.coupons)
      .where(
        and(
          sql`${s.coupons.kind} in ('rep_daily', 'rep_code') and ${s.coupons.ownerUserId} is not null`,
          dateWhere(s.coupons.createdAt, window),
          couponScope(scope),
        ),
      )
      .groupBy(s.coupons.ownerUserId),
    db
      .select({
        id: s.users.id,
        publicId: s.users.id,
        name: s.users.name,
        email: s.users.email,
        isSystem: s.users.isSystem,
        role: s.users.role,
      })
      .from(s.users),
    db
      .select({
        owner: s.orders.currentOwner,
        n: intCount,
      })
      .from(s.orders)
      .where(and(isNotNull(s.orders.currentOwner), dateWhere(s.orders.createdAt, window), ordersScope(scope)))
      .groupBy(s.orders.currentOwner),
    // Renewal rate counts the inquiries the owner holds: renewed / renewals due, by activity date.
    db
      .select({
        owner: s.inquiries.currentOwner,
        due: countWhere(renewalsDueSql),
        renewed: countWhere(renewedSql),
      })
      .from(s.inquiryActivities)
      .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
      .where(and(isNotNull(s.inquiries.currentOwner), or(renewalsDueSql, renewedSql), activityScopeWhere(scope)))
      .groupBy(s.inquiries.currentOwner),
    revenueBy(db, scope, "owner"),
    db
      .select({ actor: s.orderActivities.createdBy, n: intCount })
      .from(s.orderActivities)
      .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
      .where(and(isNotNull(s.orderActivities.createdBy), dateWhere(s.orderActivities.createdAt, window), ordersScope(scope)))
      .groupBy(s.orderActivities.createdBy),
  ]);

  // Customers log order actions too (pause, edit meals) and system users run jobs: only staff are reps.
  const repIds = new Set(staff.filter((u) => !u.isSystem && !isCustomerRole(u.role)).map((u) => u.id));
  const staffById = new Map(staff.map((u) => [u.id, u]));

  const byOwner = new Map<string, EmployeeRow>();
  const ensure = (id: string): EmployeeRow => {
    let row = byOwner.get(id);
    if (!row) {
      const user = staffById.get(id);
      row = {
        userId: id,
        publicId: user?.publicId ?? null,
        name: user?.name?.trim() || user?.email || "Unknown",
        leadsWorked: 0,
        leadsConverted: 0,
        conversionRatePct: 0,
        ticketsResolved: 0,
        avgResolutionHours: null,
        repDailyCoupons: 0,
        ordersOwned: 0,
        revenueOwned: 0,
        renewalRatePct: null,
        actions: 0,
      };
      byOwner.set(id, row);
    }
    return row;
  };

  for (const r of leadRows) {
    if (!r.owner) continue;
    const worked = Number(r.worked);
    const converted = Number(r.converted);
    const row = ensure(r.owner);
    row.leadsWorked = worked;
    row.leadsConverted = converted;
    row.conversionRatePct = worked > 0 ? ratePct(converted, worked) : 0;
  }
  for (const r of ticketRows) {
    if (!r.owner) continue;
    const row = ensure(r.owner);
    row.ticketsResolved = Number(r.resolved);
    row.avgResolutionHours = r.avgMs != null ? Math.round((Number(r.avgMs) / 3_600_000) * 10) / 10 : null;
  }
  for (const r of couponRows) {
    if (!r.owner) continue;
    ensure(r.owner).repDailyCoupons = Number(r.n);
  }
  for (const r of ownedRows) {
    if (!r.owner) continue;
    ensure(r.owner).ordersOwned = Number(r.n);
  }
  for (const r of renewalRows) {
    if (!r.owner) continue;
    const due = Number(r.due);
    const renewed = Number(r.renewed);
    ensure(r.owner).renewalRatePct = due > 0 ? ratePct(renewed, due) : null;
  }
  let unassignedRevenue = 0;
  for (const r of revenueRows) {
    if (r.key === "unknown") unassignedRevenue = r.net;
    else if (r.net !== 0) ensure(r.key).revenueOwned = r.net;
  }
  for (const r of actionRows) {
    if (r.actor) ensure(r.actor).actions = Number(r.n);
  }

  // Revenue on an order a non-staff user owns is nobody's, so it joins the unassigned bucket.
  for (const r of byOwner.values()) {
    if (!repIds.has(r.userId)) unassignedRevenue = round2(unassignedRevenue + r.revenueOwned);
  }
  const rows = [...byOwner.values()]
    .filter((r) => repIds.has(r.userId))
    .filter((r) => r.leadsWorked + r.ticketsResolved + r.repDailyCoupons + r.ordersOwned + r.actions > 0 || r.revenueOwned !== 0)
    .sort((a, b) => b.revenueOwned - a.revenueOwned || b.actions - a.actions);
  return { rows, unassignedRevenue };
}

export type EmployeeRow = {
  userId: string;
  publicId: string | null;
  name: string;
  leadsWorked: number;
  leadsConverted: number;
  conversionRatePct: number;
  ticketsResolved: number;
  avgResolutionHours: number | null;
  repDailyCoupons: number;
  ordersOwned: number;
  revenueOwned: number;
  /** Share of owned orders with a later plan by the same customer; null with no owned orders. */
  renewalRatePct: number | null;
  actions: number;
};

export type EmployeeRollup = { rows: EmployeeRow[]; unassignedRevenue: number };
