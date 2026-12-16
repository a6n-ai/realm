import { STAFF_ROLES } from "@/lib/roles";
import type { Condition, FilterCondition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql } from "@foundry/database";
import { and, asc, desc, eq, inArray, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { auditLog, customerAddresses, orderActivities, orders, users } from "@/db/schema";
import { CUSTOMER_ACTIVITY_CATEGORY_ACTIONS } from "@/lib/customer-activity/log-facets";
import {
  ORDER_ACTIONS,
  ORDER_TYPES,
  RELEVANT_USER_FIELDS,
  shapeActivityPage,
  valuesOf,
  type CustomerActivityListRow,
  type CustomerActivitySortColumn,
} from "./customer-activities-list.shape";
import type { SortState } from "@foundry/design-system/list-sort";

export type { CustomerActivityActorKind, CustomerActivityListRow, CustomerActivitySortColumn } from "./customer-activities-list.shape";
type OrderActivityType = typeof orderActivities.$inferSelect.type;
// The shared shape names the order activity types as plain strings; this keeps them in step with the enum.
ORDER_ACTIONS satisfies Partial<Record<OrderActivityType, string>>;
const orderActor = alias(users, "customer_activity_order_actor");
const orderCustomer = alias(users, "customer_activity_order_customer");
const auditActor = alias(users, "customer_activity_audit_actor");
const auditCustomer = alias(users, "customer_activity_audit_customer");
// Plan-level address moves (address-propagation.ts) are logged as notes with this prefix.
const addressNote = and(eq(orderActivities.type, "note"), like(orderActivities.note, "Delivery address changed%"))!;
function orderTypesForActions(actions: readonly string[]): OrderActivityType[] {
  return ORDER_TYPES.filter((type) => actions.includes(ORDER_ACTIONS[type]));
}

function orderActionsSql(actions: readonly string[]): SQL {
  const byType = inArray(orderActivities.type, orderTypesForActions(actions));
  return actions.includes("delivery_address_changed") ? or(byType, addressNote)! : byType;
}

function actorKindSql(
  kind: string,
  createdBy: typeof orderActivities.createdBy | typeof auditLog.createdBy,
  actorRole: typeof orderActor.role | typeof auditActor.role,
): SQL | undefined {
  if (kind === "system") return isNull(createdBy);
  if (kind === "staff") return inArray(actorRole, STAFF_ROLES);
  if (kind === "customer") return eq(actorRole, "user");
  return undefined;
}

function orderResolver() {
  const base = columnResolver({
    createdAt: orderActivities.createdAt,
    customerName: orders.fullName,
    customerEmail: orderCustomer.email,
    details: orderActivities.note,
    orderPublicId: orders.publicId,
    entityPublicId: orderActivities.publicId,
  });

  return (filter: FilterCondition) => {
    if (filter.field === "action") return orderActionsSql(valuesOf(filter));
    if (filter.field === "category") {
      const actions = valuesOf(filter).flatMap((category) =>
        category in CUSTOMER_ACTIVITY_CATEGORY_ACTIONS
          ? [...CUSTOMER_ACTIVITY_CATEGORY_ACTIONS[
              category as keyof typeof CUSTOMER_ACTIVITY_CATEGORY_ACTIONS
            ]]
          : [],
      );
      return orderActionsSql(actions);
    }
    if (filter.field === "actorKind") {
      return actorKindSql(valuesOf(filter)[0]!, orderActivities.createdBy, orderActor.role);
    }
    return base(filter);
  };
}

const auditAction = sql<string>`case
  when ${auditLog.entity} = 'customer_addresses' and ${auditLog.operation} = 'create' then 'address_added'
  when ${auditLog.entity} = 'customer_addresses' and ${auditLog.operation} = 'delete' then 'address_removed'
  when ${auditLog.entity} = 'customer_addresses'
    and ${auditLog.operation} = 'update'
    and ${auditLog.changes} ? 'isDefault' then 'default_address_changed'
  when ${auditLog.entity} = 'customer_addresses' and ${auditLog.operation} = 'update' then 'address_updated'
  when ${auditLog.entity} = 'users'
    and ${auditLog.changes} ?| array['addressLine', 'addressUnit', 'city', 'postalCode', 'province', 'addressTagId', 'deliveryStrategyId']
    then 'address_preferences_saved'
  when ${auditLog.entity} = 'users'
    and ${auditLog.changes} ?| array['dietaryNotes', 'allergens']
    then 'dietary_preferences_saved'
  when ${auditLog.entity} = 'users' and ${auditLog.changes} ? 'deliveryNotes' then 'delivery_notes_saved'
end`;

const auditCategory = sql<string>`case
  when ${auditAction} in (
    'address_added', 'address_removed', 'default_address_changed', 'address_updated',
    'address_preferences_saved'
  ) then 'addresses'
  else 'preferences'
end`;

function auditResolver() {
  const base = columnResolver({
    createdAt: auditLog.createdAt,
    customerName: auditCustomer.name,
    customerEmail: auditCustomer.email,
    orderPublicId: auditLog.entityPublicId,
    entityPublicId: auditLog.entityPublicId,
  });

  return (filter: FilterCondition) => {
    if (filter.field === "action") return inArray(auditAction, valuesOf(filter));
    if (filter.field === "category") return inArray(auditCategory, valuesOf(filter));
    if (filter.field === "actorKind") {
      return actorKindSql(valuesOf(filter)[0]!, auditLog.createdBy, auditActor.role);
    }
    if (filter.field === "details") {
      return sql`${auditLog.changes}::text ilike ${filter.value as string}`;
    }
    return base(filter);
  };
}

/**
 * Both sources apply the same filters and ordering and are read to offset + size, which is enough for a correct global
 * page.
 */
export async function listCustomerActivitiesPage(
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<CustomerActivitySortColumn> = { column: "time", dir: "desc" },
): Promise<Page<CustomerActivityListRow>> {
  const orderWhere = and(
    eq(orderCustomer.role, "user"),
    or(inArray(orderActivities.type, ORDER_TYPES), addressNote),
    conditionToSql(condition, orderResolver()),
  );
  const auditWhere = and(
    eq(auditCustomer.role, "user"),
    or(
      and(
        eq(auditLog.entity, "customer_addresses"),
        inArray(auditLog.operation, ["create", "update", "delete"]),
      ),
      and(
        eq(auditLog.entity, "users"),
        eq(auditLog.operation, "update"),
        sql`${auditLog.changes} ?| array[${sql.join(
          RELEVANT_USER_FIELDS.map((field) => sql`${field}`),
          sql`, `,
        )}]::text[]`,
      ),
    ),
    conditionToSql(condition, auditResolver()),
  );
  const orderBy = sort.dir === "asc" ? asc : desc;
  const take = (page.page + 1) * page.size;

  const [orderRows, auditRows, [{ count: orderCount }], [{ count: auditCount }]] =
    await Promise.all([
      db
        .select({
          publicId: orderActivities.publicId,
          type: orderActivities.type,
          note: orderActivities.note,
          fromStatus: orderActivities.fromStatus,
          toStatus: orderActivities.toStatus,
          createdAt: orderActivities.createdAt,
          customerName: orders.fullName,
          customerEmail: orderCustomer.email,
          customerPublicId: orderCustomer.publicId,
          actorId: orderActor.id,
          actorName: orderActor.name,
          actorEmail: orderActor.email,
          actorRole: orderActor.role,
          orderPublicId: orders.publicId,
          orderDeploymentId: orders.deploymentId,
        })
        .from(orderActivities)
        .innerJoin(orders, eq(orders.id, orderActivities.orderId))
        .innerJoin(orderCustomer, eq(orderCustomer.id, orders.userId))
        .leftJoin(orderActor, eq(orderActor.id, orderActivities.createdBy))
        .where(orderWhere)
        .orderBy(orderBy(orderActivities.createdAt))
        .limit(take),
      db
        .select({
          publicId: auditLog.publicId,
          entity: auditLog.entity,
          entityPublicId: auditLog.entityPublicId,
          operation: auditLog.operation,
          changes: auditLog.changes,
          createdAt: auditLog.createdAt,
          customerName: auditCustomer.name,
          customerEmail: auditCustomer.email,
          customerPublicId: auditCustomer.publicId,
          actorId: auditActor.id,
          actorName: auditActor.name,
          actorEmail: auditActor.email,
          actorRole: auditActor.role,
        })
        .from(auditLog)
        .leftJoin(customerAddresses, and(eq(auditLog.entity, "customer_addresses"), eq(customerAddresses.publicId, auditLog.entityPublicId)))
        .innerJoin(auditCustomer, or(
          and(eq(auditLog.entity, "users"), eq(auditCustomer.publicId, auditLog.entityPublicId)),
          eq(auditCustomer.id, customerAddresses.userId),
        ))
        .leftJoin(auditActor, eq(auditActor.id, auditLog.createdBy))
        .where(auditWhere)
        .orderBy(orderBy(auditLog.createdAt))
        .limit(take),
      db
        .select({ count: sql<number>`cast(count(*) as int)` })
        .from(orderActivities)
        .innerJoin(orders, eq(orders.id, orderActivities.orderId))
        .innerJoin(orderCustomer, eq(orderCustomer.id, orders.userId))
        .leftJoin(orderActor, eq(orderActor.id, orderActivities.createdBy))
        .where(orderWhere),
      db
        .select({ count: sql<number>`cast(count(*) as int)` })
        .from(auditLog)
        .leftJoin(customerAddresses, and(eq(auditLog.entity, "customer_addresses"), eq(customerAddresses.publicId, auditLog.entityPublicId)))
        .innerJoin(auditCustomer, or(
          and(eq(auditLog.entity, "users"), eq(auditCustomer.publicId, auditLog.entityPublicId)),
          eq(auditCustomer.id, customerAddresses.userId),
        ))
        .leftJoin(auditActor, eq(auditActor.id, auditLog.createdBy))
        .where(auditWhere),
    ]);

  return shapeActivityPage(orderRows, auditRows, page, sort, orderCount + auditCount);
}
