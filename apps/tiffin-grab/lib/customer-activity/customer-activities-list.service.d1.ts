import type { Condition, FilterCondition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql } from "@foundry/database";
import type { SortState } from "@foundry/design-system/list-sort";
import { and, asc, desc, eq, inArray, isNull, like, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { LOG_ACTIVITY_CATEGORY_TYPES } from "@/lib/order-activity/log-facets";
import { CUSTOMER_ACTIVITY_CATEGORY_ACTIONS } from "@/lib/customer-activity/log-facets";
import { STAFF_ROLES } from "@/lib/roles";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import {
  ADDRESS_FIELDS,
  ORDER_ACTIONS,
  ORDER_TYPES,
  PREFERENCE_FIELDS,
  RELEVANT_USER_FIELDS,
  shapeActivityPage,
  valuesOf,
  type CustomerActivityListRow,
  type CustomerActivitySortColumn,
} from "./customer-activities-list.shape";

const orderActor = alias(s.users, "customer_activity_order_actor");
const orderCustomer = alias(s.users, "customer_activity_order_customer");
const auditActor = alias(s.users, "customer_activity_audit_actor");
const auditCustomer = alias(s.users, "customer_activity_audit_customer");

// Plan-level address moves (address-propagation.ts) are logged as notes with this prefix.
const addressNote = and(eq(s.orderActivities.type, "note"), like(s.orderActivities.note, "Delivery address changed%"))!;

// A key counts when present, even with a null value: json_type answers 'null' for that and SQL NULL for a missing key.
const hasKey = (key: string): SQL => sql`json_type(${s.auditLog.changes}, ${`$."${key}"`}) is not null`;
const hasAnyKeyOf = (keys: readonly string[]): SQL => or(...keys.map(hasKey))!;

function orderActionsSql(actions: readonly string[]): SQL {
  const types = ORDER_TYPES.filter((type) => actions.includes(ORDER_ACTIONS[type]));
  const byType = types.length ? inArray(s.orderActivities.type, types) : sql`1 = 0`;
  return actions.includes("delivery_address_changed") ? or(byType, addressNote)! : byType;
}

function actorKindSql(kind: string, createdBy: SQLiteColumn, actorRole: SQLiteColumn): SQL | undefined {
  if (kind === "system") return isNull(createdBy);
  if (kind === "staff") return inArray(actorRole, [...STAFF_ROLES]);
  if (kind === "customer") return eq(actorRole, "user");
  return undefined;
}

function orderResolver() {
  const base = columnResolver(
    {
      createdAt: s.orderActivities.createdAt,
      customerName: s.orders.fullName,
      customerEmail: orderCustomer.email,
      details: s.orderActivities.note,
      orderPublicId: s.orders.publicId,
      entityPublicId: s.orderActivities.publicId,
    },
    "sqlite",
  );
  return (filter: FilterCondition) => {
    if (filter.field === "action") return orderActionsSql(valuesOf(filter));
    if (filter.field === "category") {
      const actions = valuesOf(filter).flatMap((category) =>
        category in CUSTOMER_ACTIVITY_CATEGORY_ACTIONS ? [...CUSTOMER_ACTIVITY_CATEGORY_ACTIONS[category as keyof typeof CUSTOMER_ACTIVITY_CATEGORY_ACTIONS]] : [],
      );
      return orderActionsSql(actions);
    }
    if (filter.field === "actorKind") return actorKindSql(valuesOf(filter)[0]!, s.orderActivities.createdBy, orderActor.role);
    return base(filter);
  };
}

const ADDRESS_USER_KEYS = hasAnyKeyOf(ADDRESS_FIELDS);
const PREFERENCE_USER_KEYS = hasAnyKeyOf(PREFERENCE_FIELDS);

const auditAction = sql<string>`case
  when ${s.auditLog.entity} = 'customer_addresses' and ${s.auditLog.operation} = 'create' then 'address_added'
  when ${s.auditLog.entity} = 'customer_addresses' and ${s.auditLog.operation} = 'delete' then 'address_removed'
  when ${s.auditLog.entity} = 'customer_addresses' and ${s.auditLog.operation} = 'update' and ${hasKey("isDefault")} then 'default_address_changed'
  when ${s.auditLog.entity} = 'customer_addresses' and ${s.auditLog.operation} = 'update' then 'address_updated'
  when ${s.auditLog.entity} = 'users' and ${ADDRESS_USER_KEYS} then 'address_preferences_saved'
  when ${s.auditLog.entity} = 'users' and ${PREFERENCE_USER_KEYS} then 'dietary_preferences_saved'
  when ${s.auditLog.entity} = 'users' and ${hasKey("deliveryNotes")} then 'delivery_notes_saved'
end`;

const auditCategory = sql<string>`case
  when ${auditAction} in ('address_added', 'address_removed', 'default_address_changed', 'address_updated', 'address_preferences_saved') then 'addresses'
  else 'preferences'
end`;

function auditResolver() {
  const base = columnResolver(
    {
      createdAt: s.auditLog.createdAt,
      customerName: auditCustomer.name,
      customerEmail: auditCustomer.email,
      orderPublicId: s.auditLog.entityPublicId,
      entityPublicId: s.auditLog.entityPublicId,
    },
    "sqlite",
  );
  return (filter: FilterCondition) => {
    if (filter.field === "action") return inArray(auditAction, valuesOf(filter));
    if (filter.field === "category") return inArray(auditCategory, valuesOf(filter));
    if (filter.field === "actorKind") return actorKindSql(valuesOf(filter)[0]!, s.auditLog.createdBy, auditActor.role);
    // SQLite's like already ignores ASCII case, which is what ilike did on Postgres.
    if (filter.field === "details") return sql`cast(${s.auditLog.changes} as text) like ${filter.value as string}`;
    return base(filter);
  };
}

const auditCustomerJoin = or(
  and(eq(s.auditLog.entity, "users"), eq(auditCustomer.publicId, s.auditLog.entityPublicId)),
  eq(auditCustomer.id, s.customerAddresses.userId),
);
const addressJoin = and(eq(s.auditLog.entity, "customer_addresses"), eq(s.customerAddresses.publicId, s.auditLog.entityPublicId));

/** Both sources apply the same filters and ordering and are read to offset + size, which is enough for a correct global page. */
/** Only the clients in `visible`: order activity by the order's client, audit rows by the customer's. Without finance:read, payment rows are left out of the query. */
export async function listCustomerActivitiesPageD1(
  db: Db,
  visible: Visible,
  finance: boolean,
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<CustomerActivitySortColumn> = { column: "time", dir: "desc" },
): Promise<Page<CustomerActivityListRow>> {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };
  const orderWhere = and(
    eq(orderCustomer.role, "user"),
    orgScope(s.orders.organizationId, visible),
    finance ? undefined : notInArray(s.orderActivities.type, [...LOG_ACTIVITY_CATEGORY_TYPES.payments]),
    or(inArray(s.orderActivities.type, [...ORDER_TYPES]), addressNote),
    conditionToSql(condition, orderResolver()),
  );
  const auditWhere = and(
    eq(auditCustomer.role, "user"),
    customerVisible(sql`${auditCustomer.id}`, visible),
    or(
      and(eq(s.auditLog.entity, "customer_addresses"), inArray(s.auditLog.operation, ["create", "update", "delete"])),
      and(eq(s.auditLog.entity, "users"), eq(s.auditLog.operation, "update"), hasAnyKeyOf(RELEVANT_USER_FIELDS)),
    ),
    conditionToSql(condition, auditResolver()),
  );
  const orderBy = sort.dir === "asc" ? asc : desc;
  const take = (page.page + 1) * page.size;

  const orderSource = () =>
    db
      .select({ n: sql<number>`count(*)` })
      .from(s.orderActivities)
      .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
      .innerJoin(orderCustomer, eq(orderCustomer.id, s.orders.userId))
      .leftJoin(orderActor, eq(orderActor.id, s.orderActivities.createdBy))
      .where(orderWhere);
  const auditSource = () =>
    db
      .select({ n: sql<number>`count(*)` })
      .from(s.auditLog)
      .leftJoin(s.customerAddresses, addressJoin)
      .innerJoin(auditCustomer, auditCustomerJoin)
      .leftJoin(auditActor, eq(auditActor.id, s.auditLog.createdBy))
      .where(auditWhere);

  const [orderRows, auditRows, [orderCount], [auditCount]] = await Promise.all([
    db
      .select({
        publicId: s.orderActivities.publicId,
        type: s.orderActivities.type,
        note: s.orderActivities.note,
        fromStatus: s.orderActivities.fromStatus,
        toStatus: s.orderActivities.toStatus,
        createdAt: s.orderActivities.createdAt,
        customerName: s.orders.fullName,
        customerEmail: orderCustomer.email,
        customerPublicId: orderCustomer.publicId,
        actorId: orderActor.id,
        actorName: orderActor.name,
        actorEmail: orderActor.email,
        actorRole: orderActor.role,
        source: s.orderActivities.source,
        orderPublicId: s.orders.publicId,
        orderDeploymentId: s.orders.deploymentId,
      })
      .from(s.orderActivities)
      .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
      .innerJoin(orderCustomer, eq(orderCustomer.id, s.orders.userId))
      .leftJoin(orderActor, eq(orderActor.id, s.orderActivities.createdBy))
      .where(orderWhere)
      .orderBy(orderBy(s.orderActivities.createdAt))
      .limit(take),
    db
      .select({
        publicId: s.auditLog.publicId,
        entity: s.auditLog.entity,
        operation: s.auditLog.operation,
        changes: s.auditLog.changes,
        createdAt: s.auditLog.createdAt,
        customerName: auditCustomer.name,
        customerEmail: auditCustomer.email,
        customerPublicId: auditCustomer.publicId,
        actorId: auditActor.id,
        actorName: auditActor.name,
        actorEmail: auditActor.email,
        actorRole: auditActor.role,
      })
      .from(s.auditLog)
      .leftJoin(s.customerAddresses, addressJoin)
      .innerJoin(auditCustomer, auditCustomerJoin)
      .leftJoin(auditActor, eq(auditActor.id, s.auditLog.createdBy))
      .where(auditWhere)
      .orderBy(orderBy(s.auditLog.createdAt))
      .limit(take),
    orderSource(),
    auditSource(),
  ]);
  return shapeActivityPage(orderRows, auditRows, page, sort, Number(orderCount?.n ?? 0) + Number(auditCount?.n ?? 0));
}
