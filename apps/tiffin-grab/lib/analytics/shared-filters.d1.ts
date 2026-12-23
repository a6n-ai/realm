import { and, asc, eq, exists, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { noOrgs } from "./metrics/scope.d1";
import type { AnalyticsFilterOptions } from "./shared-filter-params";

/** `visibleOrgIds` limits the client list (the session's visible set). */
export async function getAnalyticsFilterOptions(
  db: Db,
  visibleOrgIds: Visible,
  { tickets: withTickets = true }: { tickets?: boolean } = {},
): Promise<AnalyticsFilterOptions> {
  const hasNoOrgs = !withTickets || noOrgs({ orgIds: visibleOrgIds });
  const orderOrg = orgScope(s.orders.organizationId, visibleOrgIds);
  const hasOrderMealSize = exists(
    db.select({ one: s.orders.id }).from(s.orders).where(and(eq(s.orders.mealSizeId, s.mealSizes.id), orderOrg)),
  );
  // Explicit outer table name avoids SQLite single-table column stripping on `delivery_zones`.
  const hasOrderZone = exists(
    db.select({ one: s.orders.id }).from(s.orders).where(and(eq(s.orders.zoneId, sql.raw("delivery_zones.id")), orderOrg)),
  );
  const [planRows, sizeRows, zoneRows, orgRows, ticketRows] = await Promise.all([
    db
      .select({ value: s.plans.key, label: s.plans.name })
      .from(s.plans)
      .where(eq(s.plans.active, true))
      .orderBy(asc(s.plans.name)),
    db
      .select({ value: s.mealSizes.key, label: s.mealSizes.name, parent: s.plans.key })
      .from(s.mealSizes)
      .innerJoin(s.plans, eq(s.mealSizes.planId, s.plans.id))
      .where(and(eq(s.mealSizes.active, true), eq(s.mealSizes.custom, false), hasOrderMealSize))
      .orderBy(asc(s.mealSizes.name)),
    noVisibleOrgs(visibleOrgIds)
      ? Promise.resolve([])
      : db
          .selectDistinct({ value: s.deliveryZones.name, label: s.deliveryZones.name })
          .from(s.deliveryZones)
          .where(and(eq(s.deliveryZones.active, true), hasOrderZone, orgScope(s.deliveryZones.organizationId, visibleOrgIds)))
          .orderBy(asc(s.deliveryZones.name)),
    noVisibleOrgs(visibleOrgIds)
      ? Promise.resolve([])
      : db
          .select({ value: s.organization.id, label: s.organization.name })
          .from(s.organization)
          .where(orgScope(s.organization.id, visibleOrgIds))
          .orderBy(asc(s.organization.name)),
    hasNoOrgs
      ? Promise.resolve([])
      : db
          .selectDistinct({ category: s.tickets.category, subcategory: s.tickets.subcategory })
          .from(s.tickets)
          .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
          .where(orderOrg),
  ]);
  return {
    plans: planRows,
    mealSizes: sizeRows,
    zones: zoneRows,
    orgs: orgRows,
    tickets: ticketRows.flatMap((t) => (t.subcategory ? [{ category: t.category, subcategory: t.subcategory }] : [{ category: t.category }])),
  };
}
