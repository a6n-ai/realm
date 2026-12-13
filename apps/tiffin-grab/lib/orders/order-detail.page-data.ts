import { publicDay, publicSubscription } from "@/lib/deliveries/view/public-day";
import { NotFoundError, zonedDateIso } from "@foundry/commons";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import { enabledMethods, findMethod } from "@foundry/payments";
import { eq } from "drizzle-orm";
import type { StageInput } from "@/app/(dashboard)/dashboard/orders/[id]/stage-cards";
import { db } from "@/db/client";
import { deliveryZones, plans, users } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { receiptPath } from "@/lib/billing/receipt-link";
import { mealSizeAddons } from "@/lib/catalog/types";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { appToday } from "@/lib/dates/start-date";
import { requestNow } from "@/lib/dates/request-now";
import { appTodayIso } from "@/lib/dates/today";
import { orderTiffinCounts, type Subscription } from "@/lib/deliveries/customer-deliveries.service";
import { listDeliveries } from "@/lib/deliveries/deliveries.service";
import { lapseElapsedPausesSafe } from "@/lib/deliveries/pause-days.service";
import { getPauseLimitsForDisplay, getPauseUsage } from "@/lib/deliveries/pause-limits.service";
import { isOrderFullyPaused } from "@/lib/deliveries/pause-state";
import { dayAllowed, orderDeliveryDays, planDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { humanDate } from "@/lib/deliveries/view";
import { loadOrderWeek, type OrderWeek } from "@/lib/deliveries/view/order-week.service";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { loadSubscriptionAddons } from "@/lib/menu/order-addon-items";
import { addonWhatsAppMessage } from "@/lib/orders/addon-link-message";
import { canTakeAddonPayment } from "@/lib/orders/addon-eligibility";
import { projectedEndDate, tripsFor } from "@/lib/orders/bounded-deliveries";
import { complimentaryBlocker, orderDisplayStatus } from "@/lib/orders/display-status";
import { earliestNewPlanStart, runningPlans } from "@/lib/orders/order-window";
import { listOrderActivities, ordersService, readOrder, START_PAST_CUTOFF, type OrderDetail } from "@/lib/orders/orders.service";
import { isQuantityOrder, weeklyUnitsOf } from "@/lib/orders/ordering";
import { TEMPLATES } from "@/lib/catalog/templates";
import { inOrderStatuses, ONGOING, RUNNING } from "@/lib/orders/status";
import { isWordpressImport } from "@/lib/orders/wordpress-import";
import { getPaymentConfig } from "@/lib/payments/payment-config";
import { inStatuses, PAID, UNPAID } from "@/lib/payments/status";
import { payLink } from "@/lib/payments/stripe";
import { getClaimPaymentContext, type ClaimPaymentContext } from "@/lib/payments/verification";
import type { OrderPricingSnapshot, PricingResult } from "@/lib/pricing/types";
import { findUnpaidRenewal } from "@/lib/renewals/quick-renew.service";
import { getAppSettings } from "@/lib/settings";
import { listAssignableStaff } from "@/lib/staff/assignable-staff";
import { canReassign } from "@/lib/staff/reassign";
import { earliestTrialIso } from "@/lib/trial/schedule";
import { orderToday } from "@/lib/dates/order-today";
import { planFoodCategory } from "@/lib/orders/order-window";

// The record for one order, shared by both apps. The page guard (order:read) stays in each app. Payments and
// owed money need finance:read, complimentary tiffins and delivery status changes order:manage. Each app queues
// the on-view payment sweeps itself with what this returns beside the page.

/** The order fields the overview cards read. Everything else on the row (internal ids, raw jsonb) stays here. */
export type OverviewOrder = Pick<
  OrderDetail,
  | "publicId" | "deploymentId" | "planName" | "mealSizeName" | "frequencyKey" | "frequencyName" | "frequencyWeekdays"
  | "addons" | "categoryCounts" | "eatingDays" | "includeSaturday" | "includeSunday" | "trialLength" | "trialWeekdays"
  | "persons" | "mealSlots" | "startDate" | "durationWeeks" | "tiffinCount" | "pooledTiffinCount" | "fullName"
  | "addressLine" | "addressUnit" | "city" | "postalCode" | "deliveryInstructions" | "createdAt" | "updatedAt"
  | "total" | "perTiffinPrice" | "ordering" | "unitsPerDelivery"
> & { pricing: PricingResult | null };

export type OrderDeliveries = { status: string; paymentReview: boolean; week: OrderWeek | null; readOnly: boolean; canEditDeliveryStatus: boolean; canEditMeals: boolean };

function isPricingSnapshot(value: unknown): value is OrderPricingSnapshot {
  if (typeof value !== "object" || value == null) return false;
  return "subtotal" in value && "total" in value && Array.isArray((value as OrderPricingSnapshot).lineItems);
}

/** The quote only: the stored snapshot also holds coupon redemptions, price overrides and who made them. */
function quoteOf(value: unknown): PricingResult | null {
  if (!isPricingSnapshot(value)) return null;
  const { lineItems, adjustments, taxLines, taxTotal, tiffinCount, deliveryCount, perTiffinPrice, subtotal, total, deliveryCharge } = value;
  return { lineItems, adjustments, taxLines, taxTotal, tiffinCount, deliveryCount, perTiffinPrice, subtotal, total, deliveryCharge };
}

function overviewOrder(o: OrderDetail): OverviewOrder {
  const { publicId, deploymentId, planName, mealSizeName, frequencyKey, frequencyName, frequencyWeekdays, addons, categoryCounts, eatingDays, includeSaturday, includeSunday, trialLength, trialWeekdays, persons, mealSlots, startDate, durationWeeks, tiffinCount, pooledTiffinCount, fullName, addressLine, addressUnit, city, postalCode, deliveryInstructions, createdAt, updatedAt, total, perTiffinPrice, ordering, unitsPerDelivery } = o;
  return { publicId, deploymentId, planName, mealSizeName, frequencyKey, frequencyName, frequencyWeekdays, addons, categoryCounts, eatingDays, includeSaturday, includeSunday, trialLength, trialWeekdays, persons, mealSlots, startDate, durationWeeks, tiffinCount, pooledTiffinCount, fullName, addressLine, addressUnit, city, postalCode, deliveryInstructions, createdAt, updatedAt, total, perTiffinPrice, ordering, unitsPerDelivery, pricing: quoteOf(o.pricingSnapshot) };
}

/** The internal zone, meal size and dish ids stay on the server. */
function withoutInternalIds(week: OrderWeek): OrderWeek {
  return { ...week, plan: { ...week.plan, sub: publicSubscription(week.plan.sub), days: week.plan.days.map(publicDay) } };
}

/** What staff can change on one subscription: the delivery calendar with the customer's own actions. */
async function loadDeliveries(order: OrderDetail, weekParam: string | undefined): Promise<OrderDeliveries> {
  const planRow = await db
    .select({ planType: plans.planType, foodCategory: plans.foodCategory, tagLabel: plans.tagLabel, tagColor: plans.tagColor })
    .from(plans)
    .where(eq(plans.id, order.planId))
    .limit(1)
    .then((r) => r[0]);
  const addons = (await loadSubscriptionAddons([order.id])).get(order.id) ?? [];
  const planType = (planRow?.planType ?? "tiffin") as "tiffin" | "healthy";
  const categoryCounts = (order.categoryCounts as Record<string, number> | null) ?? {};
  const displayStatus = orderDisplayStatus(
    order.status,
    order.payments.filter((p) => !p.addonRequest).map((p) => p.status),
  );
  // While payment is unconfirmed, match the customer: schedule and picks stay hidden.
  const paymentReview = displayStatus === "payment_review";

  // A plan that still has days to deliver (the delivery schedule is manageable).
  const live = inOrderStatuses(RUNNING, order.status);
  const fullyPaused = live && (await isOrderFullyPaused(db, order.id, appTodayIso((await getAppSettings()).timezone)));
  // A finished plan still shows its days, read-only.
  const finished = order.status === "completed";
  const subscription: Subscription | null =
    live || finished
      ? {
          publicId: order.publicId,
          planName: order.planName,
          planType,
          foodCategory: planRow?.foodCategory ?? "tiffin",
          planKey: order.planKey,
          ordering: order.ordering,
          unitsPerDelivery: order.unitsPerDelivery,
          weeklyUnits: weeklyUnitsOf(order.unitsPerDelivery),
          // Day plans keep the Monday week staff have always seen.
          sundayWeek: isQuantityOrder(order) ? TEMPLATES[planType].weekStartDay === "sun" : undefined,
          status: order.status,
          displayStatus,
          fullName: order.fullName,
          addressLine: order.addressLine,
          city: order.city,
          postalCode: order.postalCode,
          zoneId: order.zoneId,
          mealSizeId: order.mealSizeId,
          mealSizeName: order.mealSizeName,
          persons: order.persons,
          categoryCounts,
          tagLabel: planRow?.tagLabel ?? null,
          tagColor: planRow?.tagColor ?? null,
          frequencyKey: order.frequencyKey,
          trial: order.trialLength != null,
          addons,
          fullyPaused,
        }
      : null;

  const week =
    subscription && order.userId != null
      ? await loadOrderWeek(order.userId, subscription, weekParam)
      : null;
  const wire = week && withoutInternalIds(week);

  // Under payment review staff can check the schedule, but nothing changes until the money is verified.
  const [canEditDeliveryStatus, canEditMeals] = await Promise.all([can({ order: ["manage"] }), can({ order: ["write"] })]);
  return { status: order.status, paymentReview, week: wire, readOnly: finished || paymentReview, canEditDeliveryStatus, canEditMeals };
}

/** Finance data only: staff claim forms and pay-link messages, looked up only for finance viewers. */
async function paymentsData(order: OrderDetail, { currency, timezone, checkoutMethodLabel, hasStripeCustomer }: { currency: string; timezone: string; checkoutMethodLabel: string | null; hasStripeCustomer: boolean }) {
  // Staff-on-behalf claim form for payments that still need a reference/screenshot.
  const claimContexts: Record<string, ClaimPaymentContext> = {};
  await Promise.all(
    order.payments
      .filter((p) => !p.addonRequest && inStatuses(UNPAID, p.status))
      .map(async (p) => {
        const ctx = await getClaimPaymentContext(p.publicId);
        if (ctx) claimContexts[p.publicId] = ctx;
      }),
  );

  const now = requestNow();
  const payMessages: Record<string, string> = {};
  for (const p of order.payments) {
    if (!p.addonRequest || p.status !== "awaiting_payment" || p.expiresAt == null || p.expiresAt <= now) continue;
    payMessages[p.publicId] = addonWhatsAppMessage({
      fullName: order.fullName,
      orderRef: order.deploymentId,
      request: p.addonRequest,
      expiresAt: p.expiresAt,
      payUrl: payLink(p.publicId),
      currency,
      timezone,
    });
  }

  const canCharge = await can({ finance: ["charge"] });
  return {
    orderId: order.publicId,
    deploymentId: order.deploymentId,
    orderTotal: Number(order.total),
    checkoutMethodLabel,
    pricingSnapshot: order.pricingSnapshot as OrderPricingSnapshot | null,
    // The stored proof is storage keys; the panel reads only the two signed links.
    payments: order.payments.map((p) => ({ ...p, proof: null })),
    payLinks: Object.fromEntries(order.payments.filter((p) => p.method === "stripe").map((p) => [p.publicId, payLink(p.publicId)])),
    payMessages,
    now,
    claimContexts,
    canCheck: canCharge,
    canRefund: await can({ finance: ["refund"] }),
    canCharge: canCharge && hasStripeCustomer,
  };
}

/** Null for an unknown order or one outside the viewer's clients. */
export async function orderDetailData(id: string, { week, free }: { week?: string; free?: string }) {
  const settingsP = getAppSettings();
  const session = await getSession();
  const visible = await resolveSessionVisibleOrgIds(session);
  let order: OrderDetail;
  try {
    order = await readOrder(id, visible);
  } catch (e) {
    void settingsP.catch(() => {});
    if (e instanceof NotFoundError) return null;
    throw e;
  }
  const finance = await can({ finance: ["read"] });

  // A paused day past its cutoff is a hold: convert it (under the order lock) before the page reads any delivery.
  if (inOrderStatuses(RUNNING, order.status)) await lapseElapsedPausesSafe(order.id);

  const [activities, settings, planRow, customer, paymentCfg, deliveryRows, zone, lookOutBy] = await Promise.all([
    listOrderActivities(order.id, { finance }),
    settingsP,
    db.select({ foodCategory: plans.foodCategory }).from(plans).where(eq(plans.id, order.planId)).limit(1).then((r) => r[0]),
    order.userId != null
      ? db
          .select({ publicId: users.publicId, name: users.name, email: users.email, phone: users.phone, stripeCustomerId: users.stripeCustomerId })
          .from(users)
          .where(eq(users.id, order.userId))
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    getPaymentConfig(),
    listDeliveries(order.id),
    order.zoneId != null
      ? db.select({ name: deliveryZones.name }).from(deliveryZones).where(eq(deliveryZones.id, order.zoneId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    order.lookOutBy != null
      ? db.select({ name: users.name }).from(users).where(eq(users.id, order.lookOutBy)).limit(1).then((r) => r[0]?.name ?? null)
      : Promise.resolve(null),
  ]);

  const settingsToday = zonedDateIso(requestNow(), settings.timezone);
  const fullyPaused = inOrderStatuses(RUNNING, order.status) && (await isOrderFullyPaused(db, order.id, settingsToday));
  const optimoRows = deliveryRows
    .filter((r) => r.deliveryDate >= settingsToday && r.status !== "cancelled")
    .map((r) => ({
      publicId: r.publicId,
      deliveryDate: r.deliveryDate,
      status: r.status,
      routeDriverName: r.routeDriverName,
      routeSyncedAt: r.routeSyncedAt,
    }));

  // Second wave: all of this needs only order/planRow, so run it together.
  const migratedWaiting = isWordpressImport(order) && order.status === "pending";
  // Ended plans get no subscription week, so their counts come straight from the delivery rows.
  const ended = order.status === "completed" || order.status === "cancelled";
  const running = inOrderStatuses(RUNNING, order.status);
  const [categoryRows, catalogSnapshot, sub, [startBlocker, startResetReason], otherPlanEnd, endedCounts, customerPlans, holds] = await Promise.all([
    dishCategoriesService.forFoodCategory(planRow?.foodCategory ?? "tiffin"),
    loadCatalogSnapshot(order.organizationId),
    loadDeliveries(order, week),
    // A WordPress plan waiting to start has its own Start plan flow.
    migratedWaiting
      ? (["Use Start plan to set when this WordPress plan begins", null] as const)
      // Hard blocker (pushed to OptimoRoute) vs. one staff can override: past cutoff, or the customer's changes.
      : Promise.all([ordersService.startChangeBlocker(order.id, order.status, db, true), ordersService.startChangeBlocker(order.id, order.status)])
        .then(([hard, any]) => [hard, hard ? null : any] as const),
    // Moving the start must not land inside another running plan of this customer.
    order.userId != null ? earliestNewPlanStart(db, order.userId, planRow?.foodCategory ?? "tiffin", order.id) : null,
    ended ? orderTiffinCounts(order.publicId) : null,
    order.userId != null ? runningPlans(db, order.userId, planRow?.foodCategory ?? "tiffin") : [],
    running
      ? Promise.all([getPauseUsage(order.id), getPauseLimitsForDisplay(order.id)]).then(([u, l]) => ({ daysUsed: u.daysUsed, maxDays: l.maxPauseDaysTotal }))
      : null,
  ]);
  // The customer's other running plans: a renewal's days sit on its own order, not this one.
  // Only plans in organizations this staff member can see: a customer can hold plans in several.
  const otherPlans = customerPlans.filter((p) => p.publicId !== order.publicId
    && (visible === "all" || (p.organizationId != null && visible.includes(p.organizationId))));
  const categoryLabels = Object.fromEntries(categoryRows.map((c) => [c.key, c.label]));
  const checkoutMethodId = (order.pricingSnapshot as { paymentMethodId?: string } | null)?.paymentMethodId;
  const checkoutMethodLabel = checkoutMethodId
    ? findMethod(paymentCfg, checkoutMethodId)?.label ?? checkoutMethodId
    : null;


  const counts = sub.week?.plan.counts ?? endedCounts;
  // Today's drop counts until the driver confirms it; a merged-away or empty row never ships.
  const next = deliveryRows
    .filter((r) => r.deliveryDate >= settingsToday && r.status === "scheduled" && r.optimoCompletionStatus !== "success"
      && r.tiffinUnits > 0 && r.mergedIntoDeliveryId == null)
    .sort((x, y) => x.deliveryDate.localeCompare(y.deliveryDate))[0];
  const paid = order.payments
    .filter((p) => inStatuses(PAID, p.status))
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const due = Math.max(Number(order.total) - paid, 0);
  const toReview = finance ? order.payments.filter((p) => p.status === "pending_verification").length : 0;
  const pendingPay = finance ? order.payments.find((p) => p.status === "pending_verification") : undefined;
  const displayStatus = orderDisplayStatus(order.status, order.payments.filter((p) => !p.addonRequest).map((p) => p.status));

  // A WordPress-imported plan waiting to be started: where WordPress left off, and when the
  // balance runs out if it starts on its next due date.
  const migratedPending = order.status === "pending" && isWordpressImport(order);
  const addonOptions = mealSizeAddons(catalogSnapshot).map((a) => ({
    key: a.key,
    name: a.name,
    pricePerTiffin: a.pricePerTiffin,
    maxQty: a.maxQty,
    existingQty: order.addons.filter((x) => x.key === a.key).reduce((s, x) => s + x.qty, 0),
  }));
  const addonMethods = enabledMethods(paymentCfg)
    .filter((m) => m.id !== "simulated")
    .map((m) => ({ id: m.id, label: m.label, requireProof: m.requireProof === true }));
  const customMealSize = catalogSnapshot.mealSizes.find((m) => m.id === order.mealSizeId)?.custom === true;
  const canAddAddons = order.trialLength == null && !customMealSize && inOrderStatuses(RUNNING, order.status)
    && canTakeAddonPayment(order, order.payments) == null;
  const frequencyKey = catalogSnapshot.frequencies.find((f) => f.id === order.frequencyId)?.key ?? null;
  const migration = migratedPending && frequencyKey
    ? {
        frequencyKey,
        eatingDays: (order.eatingDays ?? []) as DayOfWeek[],
        persons: order.persons,
        tiffinCount: order.tiffinCount,
        startDate: order.startDate,
        wordpress: (order.pricingSnapshot as OrderPricingSnapshot | null)?.wordpress ?? null,
      }
    : null;
  const projectedEnd = migration
    ? projectedEndDate({ startDate: migration.startDate, trips: tripsFor(migration.frequencyKey, migration.eatingDays), persons: migration.persons, targetTiffinCount: migration.tiffinCount })
    : null;

  const notStarted = startBlocker == null;
  const startDays = order.trialLength != null ? (order.trialWeekdays ?? []) : (counts?.deliveryWeekdays ?? []);
  const startToday = orderToday(settings, await planFoodCategory(db, order.planId));
  const calendarToday = appToday(settings.timezone);
  const startDate = {
    blockedReason: startBlocker,
    resetReason: startResetReason,
    pastCutoff: startResetReason === START_PAST_CUTOFF,
    orderId: order.publicId,
    startDate: order.startDate,
    minDate: order.trialLength != null ? earliestTrialIso(startToday, startDays) : addDaysIso(utcIso(startToday), 1),
    forceMinDate: order.trialLength != null ? earliestTrialIso(calendarToday, startDays) : addDaysIso(utcIso(calendarToday), 1),
    otherPlanEnd,
    allowedDays: startDays,
  };

  const frequencyRow = catalogSnapshot.frequencies.find((f) => f.id === order.frequencyId);
  // Saving eating days moves a WordPress plan imported as MWF onto the 5-day route (changeEatingDays).
  const deliveryRow = isWordpressImport(order) ? catalogSnapshot.frequencies.find((f) => f.key === "5_day") ?? frequencyRow : frequencyRow;
  // A meal plan has no eating days, add-ons or free tiffins to change.
  const quantity = isQuantityOrder(order);
  const canEditEating = !quantity && frequencyRow != null && order.trialLength == null
    && inOrderStatuses(ONGOING, order.status);
  const eating = canEditEating
    ? {
        orderId: order.publicId,
        eatingDays: (order.eatingDays as DayOfWeek[] | null) ?? planDeliveryDays(order, { key: frequencyRow.key, weekdays: frequencyRow.weekdays as DayOfWeek[] | null }),
        deliveryDays: orderDeliveryDays({ frequencyKey: deliveryRow!.key, weekdays: deliveryRow!.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }),
        toFiveDay: deliveryRow !== frequencyRow,
        servesWeekends: catalogSnapshot.mealSizes.find((m) => m.id === order.mealSizeId)?.servesWeekends ?? true,
        mealDays: counts?.mealDays ?? null,
        bounds: { min: settings.minTiffinsPerWeek, max: settings.maxTiffinsPerWeek },
      }
    : null;

  const compensated = new Set(deliveryRows.map((r) => r.complimentaryForDeliveryId).filter((id) => id != null).map(String));
  // A plan closes on dates alone; a past day OptimoRoute never confirmed is what its "left" count
  // still holds. Same rule as the Missed deliveries list, so staff settle it there.
  const unconfirmed = order.status === "completed"
    ? deliveryRows.filter((r) => r.status === "scheduled" && r.deliveryDate < settingsToday && r.optimoCompletionStatus !== "success"
      && r.tiffinUnits > 0 && r.mergedIntoDeliveryId == null && !compensated.has(String(r.id)))
    : [];
  const unconfirmedUnits = unconfirmed.reduce((n, r) => n + r.tiffinUnits, 0);

  // Same rule as lastTiffinSql on the orders list: the last day that was not cancelled.
  const lastTiffin = deliveryRows.filter((r) => r.status !== "cancelled").map((r) => r.deliveryDate).sort().at(-1) ?? null;
  const cancelledAt = activities.find((a) => a.type === "cancelled")?.createdAt;
  // An unpaid renewal is not a running plan yet, so it gets its own badge.
  const unpaidRenewal = finance ? await findUnpaidRenewal(order) : null;
  const renewal = otherPlans.filter((p) => p.startDate > order.startDate).sort((x, y) => x.startDate.localeCompare(y.startDate))[0];
  const stages = {
    displayStatus,
    status: order.status,
    frequencyName: order.frequencyName,
    fullyPaused,
    notStarted,
    today: settingsToday,
    startDate: order.startDate,
    createdOn: zonedDateIso(order.createdAt, settings.timezone),
    meal: `${order.planName} · ${order.mealSizeName}`,
    zoneName: zone?.name ?? null,
    tiffinCount: order.tiffinCount,
    unit: quantity ? "meal" as const : "tiffin" as const,
    complimentaryTiffins: order.complimentaryTiffins,
    persons: order.persons,
    counts,
    next: next ? { date: next.deliveryDate, driver: next.routeDriverName } : null,
    lastTiffin,
    unconfirmed: { units: unconfirmedUnits, dates: unconfirmed.map((r) => r.deliveryDate).sort() },
    renewal: renewal ? { deploymentId: renewal.deploymentId, startDate: renewal.startDate } : null,
    holds,
    money: finance
      ? {
          paid,
          total: Number(order.total),
          due,
          refunded: order.payments.filter((p) => p.status === "refunded").reduce((n, p) => n + Number(p.amount), 0),
          toReview,
        }
      : null,
    cancelledOn: cancelledAt != null ? zonedDateIso(Number(cancelledAt), settings.timezone) : null,
  };

  // Admin only; a payment-pending or a cancelled plan can't get one (grantComplimentaryTiffin enforces it too).
  const canGiveFree = !quantity && (await can({ order: ["manage"] }))
    && complimentaryBlocker(order.status, order.payments.filter((p) => !p.addonRequest).map((p) => p.status)) == null;
  const [ownerRow, mayReassign] = await Promise.all([
    order.currentOwner
      ? db.select({ publicId: users.publicId, name: users.name }).from(users).where(eq(users.id, order.currentOwner)).limit(1).then((r) => r[0] ?? null)
      : null,
    canReassign(),
  ]);
  const staffOptions = mayReassign ? await listAssignableStaff() : [];

  let complimentary = null;
  if (canGiveFree) {
    // Past deliveries a free tiffin can make up for, newest first, minus ones that already have one.
    // Any status but cancelled: a driver can mark a stop delivered that the customer never got.
    const deliveryState = (r: (typeof deliveryRows)[number]) =>
      r.holidayId != null && r.status !== "scheduled" ? "closed for a holiday"
      : r.status === "paused" ? "paused"
      : r.status === "skipped" ? (r.optimoCompletionStatus === "failed" ? "not delivered" : "on hold")
      : r.optimoCompletionStatus === "success" ? "marked delivered"
      : "not confirmed";
    const missedOptions = deliveryRows
      .filter((r) => r.deliveryDate <= settingsToday && r.status !== "cancelled" && r.mergedIntoDeliveryId == null && !compensated.has(String(r.id)))
      .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate))
      .map((r) => ({ publicId: r.publicId, label: `${humanDate(r.deliveryDate)} · ${deliveryState(r)}` }));
    complimentary = {
      orderId: order.publicId,
      ended: order.status === "completed",
      minDate: addDaysIso(utcIso(startToday), 1),
      allowedDays: ((order.trialLength != null && order.trialWeekdays?.length ? order.trialWeekdays : counts?.deliveryWeekdays) ?? []).filter((d) => dayAllowed(d as DayOfWeek, counts?.mealDays)),
      otherPlanEnd,
      missed: missedOptions,
      initialForId: free ?? null,
    };
  }

  const status = order.status;
  const page = {
    publicId: order.publicId,
    deploymentId: order.deploymentId,
    fullName: order.fullName,
    planName: order.planName,
    mealSizeName: order.mealSizeName,
    startDate: order.startDate,
    tiffinCount: order.tiffinCount,
    trial: order.trialLength != null,
    currency: settings.currency,
    timezone: settings.timezone,
    receiptHref: receiptPath(order.publicId),
    owner: ownerRow,
    reassignStaff: mayReassign ? staffOptions : null,
    lookOut: order.lookOutAt != null ? { note: order.lookOutNote, byName: lookOutBy, at: order.lookOutAt } : null,
    unpaidRenewal: unpaidRenewal ? { publicId: unpaidRenewal.publicId, deploymentId: unpaidRenewal.deploymentId } : null,
    activate: {
      status,
      migrated: isWordpressImport(order),
      paidPending: !isWordpressImport(order) && order.payments.some((p) => p.method === "stripe" && p.status === "paid"),
      migration,
    },
    projectedEnd,
    addAddons: quantity ? null : { enabled: canAddAddons, options: addonOptions, methods: addonMethods, defaultMethodId: checkoutMethodId ?? null },
    complimentary,
    startDateControl: startDate,
    eating,
    stages: stages satisfies Omit<StageInput, "fmt" | "day" | "statusLabel">,
    otherPlans: otherPlans.map((p) => ({ publicId: p.publicId, deploymentId: p.deploymentId, startDate: p.startDate, lastDay: p.lastDay, lastDelivery: p.lastDelivery, tiffinCount: p.tiffinCount })),
    pendingPay: pendingPay ? { amount: pendingPay.amount, method: pendingPay.method, reference: pendingPay.reference, hasProof: pendingPay.proofThumbUrl != null } : null,
    toReview,
    overview: {
      order: overviewOrder(order),
      customer: customer ? { publicId: customer.publicId, name: customer.name, email: customer.email, phone: customer.phone } : null,
      zoneName: zone?.name ?? null,
      categoryLabels,
    },
    deliveries: { data: sub, routing: sub.paymentReview ? [] : optimoRows },
    payments: finance ? await paymentsData(order, { currency: settings.currency, timezone: settings.timezone, checkoutMethodLabel, hasStripeCustomer: !!customer?.stripeCustomerId }) : null,
    // The log only asks whether someone did it; the staff member's internal id stays here.
    activities: activities.map(({ createdBy, deliveryId: _deliveryId, ...a }) => ({ ...a, createdBy: createdBy != null ? (true as const) : null })),
  };
  return { orderId: order.id, payments: order.payments, page };
}

export type OrderDetailPageData = NonNullable<Awaited<ReturnType<typeof orderDetailData>>>["page"];
