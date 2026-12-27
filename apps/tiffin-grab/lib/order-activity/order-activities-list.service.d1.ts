import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import type { Condition, FilterCondition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql } from "@foundry/database";
import type { SortState } from "@foundry/design-system/list-sort";
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { FINANCE_HIDDEN_LOG_TYPES, LOG_ACTIVITY_CATEGORY_TYPES } from "@/lib/order-activity/log-facets";
import { describeActivity, describeActivityActor } from "@/lib/order-activity/order-activity-describe";
import { STAFF_ROLES } from "@/lib/roles";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";


const actor = alias(s.users, "activity_actor");
const SORT_COL = { time: s.orderActivities.createdAt, customer: s.orders.fullName, action: s.orderActivities.type, actor: actor.name } as const;
const valuesOf = (f: FilterCondition): string[] => (f.operator === "in" ? (f.value as string[]) : [f.value as string]);

function activitiesResolver() {
  const base = columnResolver({
    type: s.orderActivities.type,
    createdAt: s.orderActivities.createdAt,
    note: s.orderActivities.note,
    customerName: s.orders.fullName,
    actorName: actor.name,
    actorEmail: actor.email,
    orderPublicId: s.orders.id,
  }, "sqlite");
  return (f: FilterCondition) => {
    if (f.field === "category") {
      const cat = f.value as string;
      if (!(cat in LOG_ACTIVITY_CATEGORY_TYPES)) return undefined;
      return inArray(s.orderActivities.type, [...LOG_ACTIVITY_CATEGORY_TYPES[cat as keyof typeof LOG_ACTIVITY_CATEGORY_TYPES]]);
    }
    if (f.field === "actorKind") {
      const kind = valuesOf(f)[0];
      if (kind === "system") return isNull(s.orderActivities.createdBy);
      if (kind === "staff") return inArray(actor.role, STAFF_ROLES);
      if (kind === "customer") return eq(actor.role, "user");
      return undefined;
    }
    return base(f);
  };
}

/**
 * Cross-order activity feed for Settings → Logs. Read-only; writes go through the order flows. Only the clients in `visible`; without
 * finance:read the payment rows are left out of the query, so neither rows nor totals reveal them.
 */
export async function listOrderActivitiesPageD1(
  db: Db,
  visible: Visible,
  finance: boolean,
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<ActivitySortColumn> = { column: "time", dir: "desc" },
): Promise<Page<ActivityListRow>> {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };
  const where = and(
    orgScope(s.orders.organizationId, visible),
    finance ? undefined : notInArray(s.orderActivities.type, [...FINANCE_HIDDEN_LOG_TYPES]),
    conditionToSql(condition, activitiesResolver()),
  );
  const dir = sort.dir === "asc" ? asc : desc;
  const orderBy = [dir(SORT_COL[sort.column] ?? s.orderActivities.createdAt), dir(s.orderActivities.id)];
  const [rows, [{ count }]] = await Promise.all([
    db
      .select({
        publicId: s.orderActivities.id,
        type: s.orderActivities.type,
        note: s.orderActivities.note,
        fromStatus: s.orderActivities.fromStatus,
        toStatus: s.orderActivities.toStatus,
        createdAt: s.orderActivities.createdAt,
        createdBy: s.orderActivities.createdBy,
        source: s.orderActivities.source,
        actorName: actor.name,
        actorEmail: actor.email,
        actorRole: actor.role,
        customerName: s.orders.fullName,
        orderPublicId: s.orders.id,
        orderDeploymentId: s.orders.deploymentId,
      })
      .from(s.orderActivities)
      .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
      .leftJoin(actor, eq(actor.id, s.orderActivities.createdBy))
      .where(where)
      .orderBy(...orderBy)
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(s.orderActivities)
      .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
      .leftJoin(actor, eq(actor.id, s.orderActivities.createdBy))
      .where(where),
  ]);
  return {
    items: rows.map((r) => {
      const who = describeActivityActor({ createdBy: r.createdBy == null ? null : true, actorName: r.actorName, actorEmail: r.actorEmail, actorRole: r.actorRole });
      return {
        publicId: r.publicId,
        type: r.type,
        note: r.note,
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        source: r.source,
        createdAt: r.createdAt,
        action: describeActivity(r),
        actorLabel: who.label,
        actorKind: who.kind,
        actorName: r.actorName,
        actorEmail: r.actorEmail,
        customerName: r.customerName,
        orderPublicId: r.orderPublicId,
        orderDeploymentId: r.orderDeploymentId,
      };
    }),
    page: page.page,
    size: page.size,
    total: count,
  };
}

export type ActivitySortColumn = "time" | "customer" | "action" | "actor";

export type ActivityListRow = {
  publicId: string;
  type: string;
  note: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  source: string | null;
  createdAt: number;
  action: string;
  actorLabel: string;
  actorKind: "system" | "staff" | "customer";
  actorName: string | null;
  actorEmail: string | null;
  customerName: string;
  orderPublicId: string;
  orderDeploymentId: string;
};
