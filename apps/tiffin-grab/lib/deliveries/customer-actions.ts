"use server";

import { revalidateOrder } from "@/lib/revalidate";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { revalidatePath } from "@/lib/web/cache";
import type { AddressInput } from "@foundry/address";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { currentUserId } from "@/lib/services/session-service";
import { assertCanManageDelivery, assertCanManageOrder, assertOrderUnlocked, callerIsStaff } from "@/lib/orders/access";
import { requirePermission } from "@/lib/auth/guards";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { saveMeals, type MealPickInput } from "@/lib/menu/meal-picks.service";
import { setDeliveryAddress, rescheduleDelivery } from "@/lib/deliveries/deliveries.service";
import { listPauseDays, pauseDays, releasePausedDaysDetailed, sharedCutoffHour, type PauseDay, type ReclosedDay } from "@/lib/deliveries/pause-days.service";
import { autoMovePausedOn, setAutoMovePaused } from "@/lib/deliveries/pause-auto-move";
import { applyDeliverySwap, removeDeliverySwap } from "@/lib/menu/category-swaps.service";
import { listValidSwapOptionsForDelivery } from "@/lib/menu/swap-options.service";
import type { SwapOption } from "@/lib/menu/meal-validation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, orders, plans } from "@/db/schema";
import { getAppSettings } from "@/lib/settings";
import { runAction, type ActionResult } from "@/lib/actions/action-result";
import { ordersService } from "@/lib/orders/orders.service";
import type { WeeklyCutoff } from "@/lib/settings/cutoff-hour";

// Every action gates with assertCanManage* (owner OR staff) before mutating, then stamps the
// acting user (currentUserId) — so an admin acting on a customer's order is audited as the admin.

async function revalidateDeliverySurfaces(orderPublicId: string) {
  revalidateOrder(orderPublicId, { customerApp: true, orderList: true });
}

async function orderPublicIdForDelivery(deliveryPublicId: string): Promise<string | null> {
  const [row] = await db
    .select({ publicId: orders.publicId })
    .from(deliveries)
    .innerJoin(orders, eq(deliveries.orderId, orders.id))
    .where(eq(deliveries.publicId, deliveryPublicId))
    .limit(1);
  return row?.publicId ?? null;
}

async function revalidateForDelivery(deliveryPublicId: string) {
  const orderId = await orderPublicIdForDelivery(deliveryPublicId);
  if (orderId) await revalidateDeliverySurfaces(orderId);
  else revalidatePath("/me", "layout");
}

// While an e-Transfer is unconfirmed the customer may only pick meals, so every action here
// refuses. Staff bypass inside assertOrderUnlocked.
async function assertDeliveryUnlocked(deliveryPublicId: string) {
  const orderId = await orderPublicIdForDelivery(deliveryPublicId);
  if (orderId) await assertOrderUnlocked(orderId);
}

export async function setMyDeliveryAddress(
  deliveryPublicId: string,
  pick: { addressPublicId?: string; newAddress?: AddressInput; dropOff?: DropOffValue },
): Promise<ActionResult> {
  return runAction(async () => {
    await assertCanManageDelivery(deliveryPublicId);
    await assertDeliveryUnlocked(deliveryPublicId);
    // The order owner's address book — staff acting for a customer use the customer's addresses.
    const [owner] = await db
      .select({ userId: orders.userId, orgId: orders.organizationId })
      .from(deliveries)
      .innerJoin(orders, eq(deliveries.orderId, orders.id))
      .where(eq(deliveries.publicId, deliveryPublicId))
      .limit(1);
    if (!owner?.userId) throw new NotFoundError("Delivery not found");
    await setDeliveryAddress(deliveryPublicId, pick, { userId: owner.userId, orgId: owner.orgId }, await currentUserId());
    await revalidateForDelivery(deliveryPublicId);
  });
}

export type PauseDayChoice = PauseDay;

export async function loadMyPauseDays(orderPublicId: string): Promise<ActionResult<{ days: PauseDayChoice[]; autoMove: boolean; cutoffHour: number | null; weekly: WeeklyCutoff | null }>> {
  return runAction(async () => {
    await assertCanManageOrder(orderPublicId);
    const [order] = await db.select({ id: orders.id, category: plans.foodCategory }).from(orders)
      .innerJoin(plans, eq(plans.id, orders.planId)).where(eq(orders.publicId, orderPublicId)).limit(1);
    if (!order) throw new NotFoundError("Subscription not found");
    const [days, autoMove, cutoffHour, { weeklyCutoffs }] = await Promise.all([listPauseDays(order.id), autoMovePausedOn(db, order.id), sharedCutoffHour(order.id), getAppSettings()]);
    return { days, autoMove, cutoffHour, weekly: weeklyCutoffs[order.category] ?? null };
  });
}

/** The pause drawer's switch: paused days past their cutoff go to the end of the plan. */
export async function setMyAutoMovePaused(orderPublicId: string, on: boolean): Promise<ActionResult<{ on: boolean; moved: number }>> {
  return runAction(async () => {
    await assertCanManageOrder(orderPublicId);
    await assertOrderUnlocked(orderPublicId);
    const result = await setAutoMovePaused(orderPublicId, on, await currentUserId());
    if (result.moved > 0) await revalidateDeliverySurfaces(orderPublicId);
    return result;
  });
}

/** Customer moves their plan's start before it starts. Same rules as staff without force: cutoff, allowed start days, holidays, overlap. */
export async function changeMyStartDate(orderPublicId: string, startDate: string): Promise<ActionResult> {
  return runAction(async () => {
    await assertCanManageOrder(orderPublicId);
    await assertOrderUnlocked(orderPublicId);
    // The greyed-out button is UI only: refuse blocked plans here too. changeStartDate re-checks the blocker under the lock.
    const change = await ordersService.customerStartChange(orderPublicId);
    if (!change || change.blockedReason) throw new ValidationError(change?.blockedReason ?? "This plan's start date can't change");
    await ordersService.changeStartDate(orderPublicId, startDate);
    await revalidateDeliverySurfaces(orderPublicId);
  });
}

/** `paused` is what the server changed; `skipped` are picked days whose cutoff had already passed. */
export async function pauseMyDays(orderPublicId: string, dates: string[]): Promise<ActionResult<{ paused: string[]; skipped: string[] }>> {
  return runAction(async () => {
    await assertCanManageOrder(orderPublicId);
    await assertOrderUnlocked(orderPublicId);
    const result = await pauseDays(orderPublicId, dates, await currentUserId());
    await revalidateDeliverySurfaces(orderPublicId);
    return result;
  });
}

export async function releaseMyDays(orderPublicId: string, dates: string[] | "all"): Promise<ActionResult<{ dates: string[]; reclosed: ReclosedDay[] }>> {
  return runAction(async () => {
    await assertCanManageOrder(orderPublicId);
    await assertOrderUnlocked(orderPublicId);
    const { resumed, reclosed } = await releasePausedDaysDetailed(orderPublicId, dates, await currentUserId());
    await revalidateDeliverySurfaces(orderPublicId);
    return { dates: resumed, reclosed };
  });
}

/**
 * Authoritative swap cards for the customer sheet. Renders `validBundles` only —
 * never recompute TU/divisibility/caps in React.
 */
export async function loadMySwapOptions(
  deliveryPublicId: string,
  forDate?: string,
  provisionalSwaps?: { fromCategory: string; toCategory: string; qtyFrom: number; qtyTo: number; fromRow?: number | null; receiveTu?: number | null }[],
  omitSwapPublicIds?: string[],
): Promise<ActionResult<{ options: SwapOption[] }>> {
  return runAction(async () => {
    await assertCanManageDelivery(deliveryPublicId);
    const options = await listValidSwapOptionsForDelivery(deliveryPublicId, {
      forDate,
      hideUnavailable: true,
      provisionalSwaps,
      omitSwapPublicIds,
    });
    return { options };
  });
}

// The client sends the category pair and how many picks of fromCategory to give up.
export async function applyMyDeliverySwap(deliveryPublicId: string, fromCategory: string, toCategory: string, fromPicks: number, forDate?: string, fromRow?: number | null): Promise<ActionResult> {
  return runAction(async () => {
    await assertCanManageDelivery(deliveryPublicId);
    await assertDeliveryUnlocked(deliveryPublicId);
    await applyDeliverySwap(deliveryPublicId, fromCategory, toCategory, fromPicks, await currentUserId(), forDate, fromRow);
    await revalidateForDelivery(deliveryPublicId);
  });
}

const isPickList = (picks: unknown): picks is MealPickInput[] =>
  Array.isArray(picks) && picks.length <= 100 && picks.every((p) => typeof p?.dishPublicId === "string" && typeof p.quantity === "number");

// Staff before the cutoff act like the customer's own editor; changing counts after it is an order edit.
export async function saveDeliveryMeals(deliveryPublicId: string, picks: MealPickInput[]): Promise<ActionResult> {
  return runAction(async () => {
    if (typeof deliveryPublicId !== "string" || !isPickList(picks)) throw new ValidationError("Send a list of dishes and meal counts");
    await assertCanManageDelivery(deliveryPublicId);
    let staffAfterCutoff = false;
    if (await callerIsStaff({ delivery: deliveryPublicId })) {
      const [row] = await db.select({ cutoffAt: deliveries.cutoffAt }).from(deliveries).where(eq(deliveries.publicId, deliveryPublicId)).limit(1);
      staffAfterCutoff = !!row && isCutoffPassed(row.cutoffAt, Date.now());
      await requirePermission(staffAfterCutoff ? { order: ["write"] } : { subscription: ["write"] });
    }
    await assertDeliveryUnlocked(deliveryPublicId);
    await saveMeals(deliveryPublicId, picks, { id: await currentUserId(), staffAfterCutoff });
    await revalidateForDelivery(deliveryPublicId);
  });
}

export async function removeMyDeliverySwap(deliveryPublicId: string, appliedSwapPublicId: string, forDate?: string): Promise<ActionResult> {
  return runAction(async () => {
    await assertCanManageDelivery(deliveryPublicId);
    await assertDeliveryUnlocked(deliveryPublicId);
    await removeDeliverySwap(deliveryPublicId, appliedSwapPublicId, await currentUserId(), forDate);
    await revalidateForDelivery(deliveryPublicId);
  });
}

export async function rescheduleMyDelivery(
  deliveryPublicId: string,
  newDateIso: string,
  /** Which eating day is moving; leave unset (or equal to the trip's own date) to move the whole trip. */
  sourceEatDateIso?: string,
  /** How many of that day's tiffins move (a day can hold several once tiffins have moved onto it). */
  count = 1,
): Promise<ActionResult<{ carriedOn: string; merged: boolean }>> {
  return runAction(async () => {
    await assertCanManageDelivery(deliveryPublicId);
    await assertDeliveryUnlocked(deliveryPublicId);
    const result = await rescheduleDelivery(deliveryPublicId, newDateIso, await currentUserId(), sourceEatDateIso ?? null, count);
    await revalidateForDelivery(deliveryPublicId);
    return { carriedOn: result.carriedOn, merged: result.merged, message: result.merged ? "merged" : "moved" };
  });
}
