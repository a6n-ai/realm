// SQLite twins of queries.ts (raw alias helpers plus Drizzle query fragments/counters over db/d1/schema).
import type { Condition, FilterCondition } from "@foundry/commons/model/condition";
import { columnResolver, conditionToSql } from "@foundry/database";
import { and, eq, gt, gte, inArray, isNotNull, isNull, lte, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { hasMissedDeliveries } from "@/lib/deliveries/missed-where.d1";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { ONGOING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { PENDING } from "@/lib/payments/status";
import { paymentStatusIn } from "@/lib/payments/status-sql.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

const lastTiffin = (o: string) => `(select max(ld.delivery_date) from deliveries ld where ld.order_id = ${o}.id and ld.status <> 'cancelled')`;

/** An order's last tiffin: its latest non-cancelled delivery row. `o` is the orders alias. */
export const lastTiffinD1 = (o: string): SQL => sql.raw(lastTiffin(o));

/**
 * "Renewed": any later plan by the same customer in the same food category, unpaid and waitlisted included, cancelled never. Later means it
 * starts after this plan and runs at least as long (a parallel plan that ends first is not a renewal); a plan with no tiffins yet still counts.
 */
export const laterOrderD1 = (o: string): SQL => sql.raw(`exists (select 1 from orders next_order where next_order.user_id = ${o}.user_id and next_order.id <> ${o}.id
  and next_order.status in ('pending', 'waitlisted', 'active', 'paused', 'completed') and next_order.start_date > ${o}.start_date
  and coalesce((select max(nd.delivery_date) from deliveries nd where nd.order_id = next_order.id and nd.status <> 'cancelled'), '9999-12-31') >= coalesce(${lastTiffin(o)}, '0001-01-01')
  and exists (select 1 from plans np, plans cp where np.id = next_order.plan_id and cp.id = ${o}.plan_id and np.food_category = cp.food_category))`);

/** An order's last tiffin: its latest non-cancelled delivery row (the same rule `reservedEndDatesExclusive` uses). */
// Nested on purpose: a single-table select strips table names from a fragment's own columns, which breaks the correlation.
export const lastTiffinSql = sql<string | null>`${sql`(select max(${s.deliveries.deliveryDate}) from ${s.deliveries} where ${s.deliveries.orderId} = ${s.orders.id} and ${s.deliveries.status} <> 'cancelled')`}`;

const laterOrderAnyCategoryWhere = sql`next_order.user_id = ${s.orders.userId} and next_order.id <> ${s.orders.id} and next_order.status in ('pending', 'waitlisted', 'active', 'paused', 'completed') and next_order.start_date > ${s.orders.startDate} and coalesce((select max(nd.delivery_date) from ${s.deliveries} as nd where nd.order_id = next_order.id and nd.status <> 'cancelled'), '9999-12-31') >= coalesce(${lastTiffinSql}, '0001-01-01')`;
const laterOrderWhere = sql`${laterOrderAnyCategoryWhere} and exists (select 1 from ${s.plans} as np, ${s.plans} as cp where np.id = next_order.plan_id and cp.id = ${s.orders.planId} and np.food_category = cp.food_category)`;
const laterOrder = (extra?: SQL) => sql`exists (select 1 from ${s.orders} as next_order where ${laterOrderWhere}${extra ? sql` and ${extra}` : sql``})`;

/** The customer already has a later plan (any start date, unpaid and waitlisted included). */
export const laterOrderSql = sql<boolean>`${laterOrder()}`;

/** `laterOrderSql` over every food category: the referral payout counts any later plan. */
export const laterOrderAnyCategorySql = sql<boolean>`exists (select 1 from ${s.orders} as next_order where ${laterOrderAnyCategoryWhere})`;

/** Trial conversion: a later plan that is not itself a trial. */
export const laterPaidOrderSql = sql<boolean>`${laterOrder(sql`next_order.trial_length is null`)}`;

const laterBookedAt = (extra?: SQL) => sql<number | null>`(select min(next_order.created_at) from ${s.orders} as next_order where ${laterOrderWhere}${extra ? sql` and ${extra}` : sql``})`;

/** When the first plan counted by `laterOrderSql` was booked (epoch ms), or null. */
export const laterOrderBookedAtSql = laterBookedAt();

/** When the first plan counted by `laterPaidOrderSql` was booked (epoch ms), or null. */
export const laterPaidOrderBookedAtSql = laterBookedAt(sql`next_order.trial_length is null`);

/** `laterOrderBookedAtSql`, or `laterPaidOrderBookedAtSql` when `paidPlansOnly` (trial-conversion rule). */
export const laterBookedAtFor = (paidPlansOnly: boolean) => laterBookedAt(paidPlansOnly ? sql`next_order.trial_length is null` : undefined);

// Max, not min: a staff status holds until a plan is booked after it, not until the first later plan.
const latestLaterBookedAt = (extra?: SQL) => sql<number | null>`(select max(next_order.created_at) from ${s.orders} as next_order where ${laterOrderWhere}${extra ? sql` and ${extra}` : sql``})`;

/** `laterBookedAtFor`, but the newest booking counted by it. */
export const laterBookedAtLatestFor = (paidPlansOnly: boolean) => latestLaterBookedAt(paidPlansOnly ? sql`next_order.trial_length is null` : undefined);

export type RenewalStatus = "renewed" | "unpaid" | "waitlisted" | "none";

/**
 * Where the renewal stands, best later plan first: one running, finished or paid wins over an
 * unpaid one, which wins over a waitlisted one. `paidPlansOnly` ignores later trials (Trial conversion).
 */
export function renewalStatusSql(paidPlansOnly = false) {
  const plan = (extra: SQL) => laterOrder(paidPlansOnly ? sql`next_order.trial_length is null and ${extra}` : extra);
  const paid = sql`exists (select 1 from ${s.payments} as np where np.order_id = next_order.id and np.status in ('paid', 'simulated_paid'))`;
  return sql<RenewalStatus>`case
    when ${plan(sql`(next_order.status in ('active', 'paused', 'completed') or ${paid})`)} then 'renewed'
    when ${plan(sql`next_order.status = 'pending'`)} then 'unpaid'
    when ${plan(sql`next_order.status = 'waitlisted'`)} then 'waitlisted'
    else 'none' end`;
}

/** Orders the badge reads as Payment review: same rule as `orderDisplayStatus`, over every payment row. */
export function paymentReviewWhere() {
  return and(
    orderStatusIn(ONGOING),
    sql`exists (select 1 from ${s.payments} where ${s.payments.orderId} = ${s.orders.id} and ${s.payments.addonRequest} is null and ${paymentStatusIn(PENDING)})`,
  );
}

async function countVisibleOrders(db: Db, where: SQL | undefined, visible: Visible): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const [row] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(s.orders)
    .where(and(where, orgScope(s.orders.organizationId, visible)));
  return Number(row?.count ?? 0);
}

/** Orders waiting on a payment claim or staff verification, for the Payment review tab badge. */
export const countPaymentReviewOrders = (db: Db, visible: Visible) =>
  countVisibleOrders(db, paymentReviewWhere(), visible);

/** ISO dates (app timezone), both inclusive. */
export type FreeTiffinRange = { from: string; to: string };

/**
 * Orders where staff gave free tiffins on top of the plan (`complimentary_tiffins`), cancelled ones left out.
 * With a range, only orders with a free tiffin scheduled in it: the analytics Free tiffins rule, so both agree.
 */
export const freeTiffinsWhere = (range?: FreeTiffinRange) =>
  and(
    gt(s.orders.complimentaryTiffins, 0),
    ne(s.orders.status, "cancelled"),
    range
      ? sql`exists (select 1 from ${s.deliveries} where ${s.deliveries.orderId} = ${s.orders.id} and ${s.deliveries.complimentaryNote} is not null
          and ${s.deliveries.status} = 'scheduled' and ${s.deliveries.deliveryDate} between ${range.from} and ${range.to})`
      : undefined,
  );

function epochBoundsWhere(col: AnyColumn, sp: { from?: string; to?: string }): SQL | undefined {
  const num = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const a = num(sp.from);
  const b = num(sp.to);
  if (a != null && b != null) return and(gte(col, Math.min(a, b)), lte(col, Math.max(a, b)));
  if (a != null) return gte(col, a);
  if (b != null) return lte(col, b);
  return undefined;
}

/** Free-tiffin orders, optionally only those created inside an epoch-ms window (the list's date picker). */
export const countFreeTiffinOrders = (db: Db, visible: Visible, created?: { from?: string; to?: string }) =>
  countVisibleOrders(db, and(freeTiffinsWhere(), created ? epochBoundsWhere(s.orders.createdAt, created) : undefined), visible);

function filterValues(f: FilterCondition): string[] {
  return f.operator === "in" ? (f.value as string[]) : [String(f.value)];
}

const inStrings = (col: AnyColumn, vals: readonly string[]): SQL =>
  vals.length === 0
    ? sql`1 = 0`
    : vals.length <= 90
      ? inArray(col, [...vals])
      : sql`${col} in (select value from json_each(${JSON.stringify(vals)}))`;

// Plan and meal-size tier live on joined tables. The URL carries the plan key
// or tier name; a subquery resolves it so the orders list can open the rows
// behind an analytics figure without putting an internal id in the link.
function ordersListResolver(db: Db) {
  const cols = {
    status: s.orders.status,
    fullName: s.orders.fullName,
    deploymentId: s.orders.deploymentId,
    createdAt: s.orders.createdAt,
    startDate: s.orders.startDate,
  } as const;
  const base = columnResolver(cols, "sqlite");
  return (f: FilterCondition) => {
    if (f.field === "owner") {
      const vals = filterValues(f);
      const ids = vals.filter((v) => v !== UNASSIGNED_OWNER);
      return or(
        vals.includes(UNASSIGNED_OWNER) ? isNull(s.orders.currentOwner) : undefined,
        ids.length ? inArray(s.orders.currentOwner, db.select({ id: s.users.id }).from(s.users).where(inStrings(s.users.publicId, ids))) : undefined,
      ) ?? sql`1 = 0`;
    }
    if (f.field === "planType") {
      const v = filterValues(f)[0];
      return v === "trial" ? isNotNull(s.orders.trialLength) : isNull(s.orders.trialLength);
    }
    if (f.field === "frequency") {
      return inArray(s.orders.frequencyId, db.select({ id: s.deliveryFrequencies.id }).from(s.deliveryFrequencies).where(inStrings(s.deliveryFrequencies.key, filterValues(f))));
    }
    if (f.field === "plan") {
      return inArray(
        s.orders.planId,
        db.select({ id: s.plans.id }).from(s.plans).where(inStrings(s.plans.key, filterValues(f))),
      );
    }
    if (f.field === "tier") {
      return inArray(
        s.orders.mealSizeId,
        db
          .select({ id: s.mealSizes.id })
          .from(s.mealSizes)
          .where(
            and(
              inStrings(s.mealSizes.tier, filterValues(f)),
              eq(s.mealSizes.custom, false),
            ),
          ),
      );
    }
    if (f.field === "mealSize") {
      return inArray(s.orders.mealSizeId, db.select({ id: s.mealSizes.id }).from(s.mealSizes).where(inStrings(s.mealSizes.key, filterValues(f))));
    }
    if (f.field === "zone") {
      return inArray(s.orders.zoneId, db.select({ id: s.deliveryZones.id }).from(s.deliveryZones).where(inStrings(s.deliveryZones.name, filterValues(f))));
    }
    if (f.field === "org") return inStrings(s.orders.organizationId, filterValues(f));
    // Orders carry no email of their own; search matches the account's.
    if (f.field === "email") {
      const pattern = String(f.value);
      return inArray(
        s.orders.userId,
        db.select({ id: s.users.id }).from(s.users).where(sql`lower(${s.users.email}) like lower(${pattern})`),
      );
    }
    return base(f);
  };
}

export interface OrdersListOpts {
  lookOutOnly?: boolean;
  paymentReview?: boolean;
  freeTiffins?: boolean;
  /** Free tiffins tab: only orders with a free tiffin in this range. */
  freeRange?: FreeTiffinRange;
  /** today in the app timezone; keeps orders with a missed delivery before it. */
  missedAsOf?: string;
  /**
   * Orders cancelled inside this epoch window (by the cancel activity timestamp),
   * matching the Orders "Cancelled" KPI — not `orders.created_at`.
   */
  cancelledInRange?: { from: number; to: number };
}

const cancelledInRangeWhere = (range: { from: number; to: number }) =>
  sql`exists (
    select 1 from ${s.orderActivities} oa
    where oa.order_id = ${s.orders.id}
      and oa.type = 'cancelled'
      and oa.created_at between ${range.from} and ${range.to}
  )`;

// Shared by the Orders listing and its count. `visible` is and-ed last, so no facet can widen the scope.
export function ordersListWhere(db: Db, condition: Condition | undefined, visible: Visible, opts: OrdersListOpts = {}) {
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  return and(
    conditionToSql(condition, ordersListResolver(db)),
    opts.lookOutOnly ? isNotNull(s.orders.lookOutAt) : undefined,
    opts.freeTiffins ? freeTiffinsWhere(opts.freeRange) : undefined,
    opts.paymentReview ? paymentReviewWhere() : undefined,
    opts.missedAsOf ? hasMissedDeliveries(opts.missedAsOf) : undefined,
    opts.cancelledInRange ? cancelledInRangeWhere(opts.cancelledInRange) : undefined,
    orgScope(s.orders.organizationId, visible),
  );
}
