import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, mealSizes, orders, plans, users } from "@/db/schema";
import type { PlanType } from "@/db/schema/enums";
import { fulfillmentReadyOrder } from "@/lib/orders/fulfillment";
import { effectiveAddress } from "@/lib/deliveries/row-state";
import { dropOffTexts } from "@/lib/deliveries/address-drop-off.service";
import { STATUS_DAY_STATUSES, driverNote, toStatusRows, type DayDeliveryStatusRow } from "./day-deliveries.pure";

export { STATUS_DAY_STATUSES, driverNote, toStatusRows, type DayDeliveryStatusRow } from "./day-deliveries.pure";

export type DayDeliveryRow = {
  delivery: typeof deliveries.$inferSelect;
  order: typeof orders.$inferSelect;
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

/**
 * Every scheduled delivery for one date, with who and where — the transpose of the
 * per-order reads the rest of the app does.
 *
 * Deliberately independent of the menu week: an address is known whether or not a menu is
 * released, and route planning must not silently return nothing because the kitchen has
 * not published the week yet.
 */
const SCHEDULED_ONLY = ["scheduled"] as const;

export async function loadDayDeliveries(
  dateIso: string,
  statuses: readonly ("scheduled" | "paused" | "skipped" | "cancelled")[] = SCHEDULED_ONLY,
): Promise<DayDeliveryRow[]> {
  const rows = await db
    .select({
      delivery: deliveries,
      order: orders,
      planName: plans.name,
      planType: plans.planType,
      foodCategory: plans.foodCategory,
      mealSizeName: mealSizes.name,
      customerEmail: users.email,
      customerPhone: users.phone,
    })
    .from(deliveries)
    .innerJoin(orders, eq(deliveries.orderId, orders.id))
    .innerJoin(plans, eq(orders.planId, plans.id))
    .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
    .leftJoin(users, eq(orders.userId, users.id))
    .where(
      and(
        eq(deliveries.deliveryDate, dateIso),
        inArray(deliveries.status, [...statuses]),
        fulfillmentReadyOrder(),
      ),
    )
    .orderBy(asc(deliveries.id));

  const addresses = rows.map((r) => effectiveAddress(r.delivery, r.order));
  const dropOffs = await dropOffTexts(addresses.map((a) => ({ tagId: a.deliveryTagId, strategyIds: a.deliveryStrategyIds })));
  return rows.map((r, i) => ({ ...r, dropOff: dropOffs[i]!, driverNote: driverNote(dropOffs[i]!, addresses[i]!.deliveryInstructions) }));
}

/** Every delivery for the date, including ones the packing sheet leaves out once the day has passed. */
export async function listDayDeliveryStatuses(dateIso: string, foodCategory?: string): Promise<DayDeliveryStatusRow[]> {
  const rows = await loadDayDeliveries(dateIso, STATUS_DAY_STATUSES);
  return toStatusRows(foodCategory ? rows.filter((r) => r.foodCategory === foodCategory) : rows, Date.now());
}


