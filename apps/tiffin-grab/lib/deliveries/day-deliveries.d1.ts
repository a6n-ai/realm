import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { dropOffTexts } from "@/lib/deliveries/address-drop-off.service.d1";

type PlanType = typeof s.plans.$inferSelect["planType"];
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { WP_PREFIX } from "@/lib/orders/wordpress-import";
import { PAID, PENDING } from "@/lib/payments/status";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { STATUS_DAY_STATUSES, driverNote, toStatusRows, type DayDeliveryStatusRow } from "./day-deliveries.pure";

export { STATUS_DAY_STATUSES, driverNote, toStatusRows, type DayDeliveryStatusRow } from "./day-deliveries.pure";

export type DayDeliveryRow = {
  delivery: typeof s.deliveries.$inferSelect;
  order: typeof s.orders.$inferSelect;
  planName: string;
  planType: PlanType;
  foodCategory: string;
  mealSizeName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  /** The trip address's drop-off ("Apartment: Lobby"), for OptimoRoute's delivery-type field. */
  dropOff: string | null;
  /** What the driver reads: drop-off, then the address's own instructions. Same on label and route. */
  driverNote: string | null;
};

const SCHEDULED_ONLY = ["scheduled"] as const;

const paidList = sql.join(PAID.map((st) => sql`${st}`), sql`, `);
const pendingList = sql.join(PENDING.map((st) => sql`${st}`), sql`, `);

export function fulfillmentReadyOrder() {
  return and(
    inArray(s.orders.status, ["active", "completed"]),
    or(
      and(eq(s.orders.total, "0"), sql`substr(${s.orders.deploymentId}, 1, ${WP_PREFIX.length}) = ${WP_PREFIX}`),
      sql`exists (select 1 from payments p where p.order_id = ${s.orders.id} and p.status in (${paidList}))`,
    ),
    sql`not exists (select 1 from payments p where p.order_id = ${s.orders.id} and p.addon_request is null and p.status in (${pendingList}))`,
  );
}

/**
 * Every scheduled delivery for one date, with who and where — the transpose of the
 * per-order reads the rest of the app does.
 */
export async function loadDayDeliveries(
  db: Db,
  dateIso: string,
  /** Staff's client scope. Required: omitting it must not mean every client. */
  visible: Visible,
  statuses: readonly ("scheduled" | "paused" | "skipped" | "cancelled")[] = SCHEDULED_ONLY,
  /** "route": the OptimoRoute day, so a delivery sent early with another day's route belongs to that day and not to its own. */
  by: "delivery" | "route" = "delivery",
): Promise<DayDeliveryRow[]> {
  if (noVisibleOrgs(visible) || statuses.length === 0) return [];
  const rows = await db
    .select({
      delivery: s.deliveries,
      order: s.orders,
      planName: s.plans.name,
      planType: s.plans.planType,
      foodCategory: s.plans.foodCategory,
      mealSizeName: s.mealSizes.name,
      customerEmail: s.users.email,
      customerPhone: s.users.phone,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(
      and(
        by === "route"
          ? or(and(eq(s.deliveries.deliveryDate, dateIso), isNull(s.deliveries.routeDate)), eq(s.deliveries.routeDate, dateIso))
          : eq(s.deliveries.deliveryDate, dateIso),
        inArray(s.deliveries.status, [...statuses]),
        fulfillmentReadyOrder(),
        orgScope(s.orders.organizationId, visible),
      ),
    )
    .orderBy(asc(s.deliveries.createdAt), sql`${s.deliveries}.rowid`);

  const addresses = rows.map((r) => effectiveAddress(r.delivery, r.order));
  const dropOffs = await dropOffTexts(db, addresses.map((a) => ({ tagId: a.deliveryTagId, strategyIds: a.deliveryStrategyIds })));
  return rows.map((r, i) => ({ ...r, dropOff: dropOffs[i]!, driverNote: driverNote(dropOffs[i]!, addresses[i]!.deliveryInstructions) }));
}

/** Every delivery for the date, including ones the packing sheet leaves out once the day has passed. */
export async function listDayDeliveryStatuses(
  db: Db,
  dateIso: string,
  visible: Visible,
  foodCategory?: string,
  now = Date.now(),
): Promise<DayDeliveryStatusRow[]> {
  const rows = await loadDayDeliveries(db, dateIso, visible, STATUS_DAY_STATUSES);
  return toStatusRows(foodCategory ? rows.filter((r) => r.foodCategory === foodCategory) : rows, now);
}
