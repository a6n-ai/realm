import { NotFoundError, zonedDateIso } from "@foundry/commons";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import { enabledMethods, findMethod, type PaymentConfig } from "@foundry/payments";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { StageInput } from "@/app/(dashboard)/dashboard/orders/[id]/stage-cards";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { receiptPath } from "@/lib/billing/receipt-link";
import { categoryPortionsForMealSize, categoryPortionSlotsForMealSize } from "@/lib/catalog/category-portions";
import { dropOffCatalog } from "@/lib/catalog/drop-off";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { TEMPLATES } from "@/lib/catalog/templates";
import { mealSizeAddons, toClientCatalog, type CatalogSnapshot } from "@/lib/catalog/types";
import { orderToday } from "@/lib/dates/order-today";
import { appToday } from "@/lib/dates/start-date";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import {
  makeupSourceIdsForOrder,
  myAgendaDots,
  myCalendar,
  myDeliveries,
  myPausePanel,
  mySubscriptionWindows,
  myTiffinCounts,
  orderTiffinCounts,
  type Subscription,
} from "@/lib/deliveries/customer-deliveries.service.d1";
import { listDeliveries } from "@/lib/deliveries/deliveries.service.d1";
import { holidayNamesForUser } from "@/lib/deliveries/holidays.service.d1";
import { lapseElapsedPausesSafe } from "@/lib/deliveries/pause-days.service.d1";
import { getPauseLimitsForDisplay, getPauseUsage } from "@/lib/deliveries/pause-limits.service.d1";
import { isOrderFullyPaused } from "@/lib/deliveries/pause-state.d1";
import { dayAllowed, orderDeliveryDays, planDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { buildTrips, humanDate } from "@/lib/deliveries/view";
import { buildPlanContext, dropOffCategory, toCalendarInputs, type PlanView } from "@/lib/deliveries/view/adapter";
import { defaultWeek, parseWeekParam, splitAgenda, weekStartOn } from "@/lib/deliveries/view/week";
import { chunks } from "@/lib/menu/batch.d1";
import { forFoodCategory, swapCategoriesForMealSize } from "@/lib/menu/dish-categories.d1";
import { portionsAfterSwaps } from "@/lib/menu/eating-day-portions.d1";
import { loadSubscriptionAddons } from "@/lib/menu/order-addon-items.d1";
import { canTakeAddonPayment } from "@/lib/orders/addon-eligibility";
import { addonWhatsAppMessage } from "@/lib/orders/addon-link-message";
import { projectedEndDate, tripsFor } from "@/lib/orders/bounded-deliveries";
import { complimentaryBlocker, orderDisplayStatus } from "@/lib/orders/display-status";
import { earliestNewPlanStart, reservedEndDatesExclusive } from "@/lib/orders/order-window.d1";
import { isQuantityOrder, weeklyUnitsOf } from "@/lib/orders/ordering";
import { listOrderActivities, readOrder, START_PAST_CUTOFF, startChangeBlocker, type ProofView } from "@/lib/orders/orders.service.d1";
import { inOrderStatuses, ONGOING, RUNNING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { isWordpressImport } from "@/lib/orders/wordpress-import";
import { getClaimPaymentContext } from "@/lib/payments/claim.d1";
import { getPaymentConfig } from "@/lib/payments/payment-config.d1";
import { inStatuses, PAID, UNPAID } from "@/lib/payments/status";
import type { ClaimPaymentContext } from "@/lib/payments/verification.d1";
import type { OrderPricingSnapshot } from "@/lib/pricing/types";
import { findUnpaidRenewal } from "@/lib/renewals/quick-renew.service.d1";
import { createAddressServiceD1 } from "@/lib/services/addresses.d1";
import { getAppSettingsD1, type AppSettingsD1 } from "@/lib/settings/settings.d1";
import { listAssignableStaff } from "@/lib/staff/assignable-staff.d1";
import { canReassign } from "@/lib/staff/reassign.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { earliestTrialIso } from "@/lib/trial/schedule";
import {
  deliveryStateLabel,
  overviewOrder,
  withoutInternalIds,
  type OrderDeliveries,
  type OrderWeek,
  type OverviewOrder,
} from "./order-detail.page-data.pure";

export type { OrderDeliveries, OverviewOrder };

export type OrderDetailPerms = {
  orderManage: boolean;
  orderWrite: boolean;
  financeRead: boolean;
  financeCharge: boolean;
  financeRefund: boolean;
  memberUpdate: boolean;
};

export type OrderDetailOpts = {
  week?: string;
  free?: string;
  now?: number;
  /** Required: without it every payment reads as having no proof, so `pendingPay.hasProof` would be false. */
  proofView: ProofView;
  /** Required: the site origin the customer pay link is built on. */
  payOrigin: string;
};

type LoadedOrder = Awaited<ReturnType<typeof readOrder>>;

async function loadOrderWeekD1(
  db: Db,
  userId: string,
  sub: Subscription,
  weekParam: string | undefined,
  opts: { settings: AppSettingsD1; catalog: CatalogSnapshot; orgId: string | null; now: number },
): Promise<OrderWeek | null> {
  const { timezone, cutoffHour } = opts.settings;
  const { now } = opts;
  const today = zonedDateIso(now, timezone);
  const window = (await mySubscriptionWindows(db, userId, today))[sub.publicId];
  if (!window) return null;

  const sunday = sub.sundayWeek === true;
  const firstWeek = weekStartOn(window.first, sunday);
  const lastWeek = weekStartOn(window.last, sunday);
  const all = await myAgendaDots(db, userId, addDaysIso(firstWeek, -3), addDaysIso(lastWeek, 13));
  const { agenda, otherPlanDays } = splitAgenda(all, sub.publicId, window.first, sub.foodCategory);
  const requested = parseWeekParam(weekParam, sunday) ?? defaultWeek(today, window.first, sunday);
  const weekStart = requested < firstWeek ? firstWeek : requested > lastWeek ? lastWeek : requested;
  const from = addDaysIso(weekStart, -3);
  const until = addDaysIso(weekStart, 6);
  const deps = d1CalendarDeps(db);
  const addresses = createAddressServiceD1(db, { zoneFor: async () => null, now: () => now });

  const [rows, days, counts, pause, makeupSources, categoryRows, swapCategories, holidays, savedAddresses] = await Promise.all([
    myDeliveries(db, userId, from, until),
    myCalendar(db, userId, sub.publicId, { from, until }, now, deps),
    myTiffinCounts(db, userId, sub.publicId),
    myPausePanel(db, userId, sub.publicId),
    makeupSourceIdsForOrder(db, sub.publicId),
    forFoodCategory(db, sub.foodCategory),
    swapCategoriesForMealSize(db, sub.mealSizeId),
    holidayNamesForUser(db, userId, today),
    addresses.list({ userId, orgId: opts.orgId }),
  ]);
  const categoryLabels = Object.fromEntries(categoryRows.map((r) => [r.key, r.label]));
  const ctx = buildPlanContext({ counts, cutoffHour, timezone, limits: opts.settings, startDate: window.first, holidays, otherPlanDays });
  const [portionsByDate, addressDropOffs] = await Promise.all([
    portionsAfterSwaps(db, sub.publicId, days),
    dropOffsFor(db, savedAddresses.map((a) => a.publicId)),
  ]);
  const plan: PlanView = {
    orderId: sub.publicId,
    // PlanView still carries the Postgres service types (bigint ids); the adapter and views never read an id as a number.
    sub: sub as unknown as PlanView["sub"],
    counts,
    ctx,
    pause,
    startChange: null,
    today,
    days: days as unknown as PlanView["days"],
    categoryLabels,
    categoryPortions: categoryPortionsForMealSize(opts.catalog.mealSizes, sub.mealSizeId as unknown as bigint),
    categoryPortionSlots: categoryPortionSlotsForMealSize(opts.catalog.mealSizes, sub.mealSizeId as unknown as bigint, sub.addons),
    portionsByDate,
    swapCategories: Object.fromEntries(swapCategories),
    savedAddresses,
    addressDropOffs,
    dropOff: dropOffCatalog(toClientCatalog(opts.catalog).deliveryCharges, opts.catalog.waivers, dropOffCategory(sub)),
  };
  const inputs = toCalendarInputs({
    days: days as unknown as PlanView["days"],
    rows: rows.filter((r) => r.orderPublicId === sub.publicId) as unknown as Parameters<typeof toCalendarInputs>[0]["rows"],
    makeupSources,
    categoryLabels,
    swapCategories: Object.fromEntries(swapCategories),
  });
  return { plan, trips: buildTrips(inputs, now, ctx, sub.publicId), agenda, weekStart, firstWeek, lastWeek, now };
}

async function loadDeliveries(
  db: Db,
  order: LoadedOrder,
  planRow: { planType: "tiffin" | "healthy"; foodCategory: string; tagLabel: string | null; tagColor: string | null } | undefined,
  fullyPaused: boolean,
  settings: AppSettingsD1,
  catalogP: Promise<CatalogSnapshot>,
  perms: Pick<OrderDetailPerms, "orderManage" | "orderWrite">,
  weekParam: string | undefined,
  now: number,
): Promise<OrderDeliveries> {
  const addons = (await loadSubscriptionAddons(db, [order.id])).get(order.id) ?? [];
  const planType = (planRow?.planType ?? "tiffin") as "tiffin" | "healthy";
  const categoryCounts = (order.categoryCounts as Record<string, number> | null) ?? {};
  const displayStatus = orderDisplayStatus(
    order.status,
    order.payments.filter((p) => !p.addonRequest).map((p) => p.status),
  );
  const paymentReview = displayStatus === "payment_review";
  const live = inOrderStatuses(RUNNING, order.status);
  const finished = order.status === "completed";

  const subscription: Subscription | null =
    live || finished
      ? {
          publicId: order.id,
          planName: order.planName,
          planType,
          foodCategory: planRow?.foodCategory ?? "tiffin",
          planKey: order.planKey,
          ordering: order.ordering,
          unitsPerDelivery: order.unitsPerDelivery,
          weeklyUnits: weeklyUnitsOf(order.unitsPerDelivery),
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
      ? await loadOrderWeekD1(db, order.userId, subscription, weekParam, {
          settings,
          catalog: await catalogP,
          orgId: order.organizationId,
          now,
        })
      : null;
  const wire = week && withoutInternalIds(week);

  return {
    status: order.status,
    paymentReview,
    week: wire,
    readOnly: finished || paymentReview,
    canEditDeliveryStatus: perms.orderManage,
    canEditMeals: perms.orderWrite,
  };
}

async function paymentsData(
  db: Db,
  order: LoadedOrder,
  visible: Visible,
  paymentCfg: PaymentConfig,
  perms: Pick<OrderDetailPerms, "financeCharge" | "financeRefund">,
  {
    currency,
    timezone,
    checkoutMethodLabel,
    hasStripeCustomer,
    now,
    payOrigin,
  }: {
    currency: string;
    timezone: string;
    checkoutMethodLabel: string | null;
    hasStripeCustomer: boolean;
    now: number;
    payOrigin: string;
  },
) {
  const claimContexts: Record<string, ClaimPaymentContext> = {};
  await Promise.all(
    order.payments
      .filter((p) => !p.addonRequest && inStatuses(UNPAID, p.status))
      .map(async (p) => {
        const ctx = await getClaimPaymentContext(db, { kind: "staff", userId: "", visible }, p.publicId, paymentCfg);
        if (ctx) claimContexts[p.publicId] = ctx;
      }),
  );

  const origin = payOrigin.replace(/\/+$/, "");
  const payUrlFor = (paymentPublicId: string) => `${origin}/me/pay/${paymentPublicId}`;
  const payMessages: Record<string, string> = {};
  for (const p of order.payments) {
    if (!p.addonRequest || p.status !== "awaiting_payment" || p.expiresAt == null || p.expiresAt <= now) continue;
    payMessages[p.publicId] = addonWhatsAppMessage({
      fullName: order.fullName,
      orderRef: order.deploymentId,
      request: p.addonRequest,
      expiresAt: p.expiresAt,
      payUrl: payUrlFor(p.publicId),
      currency,
      timezone,
    });
  }

  const canCharge = perms.financeCharge;
  return {
    orderId: order.id,
    deploymentId: order.deploymentId,
    orderTotal: Number(order.total),
    checkoutMethodLabel,
    pricingSnapshot: order.pricingSnapshot as OrderPricingSnapshot | null,
    payments: order.payments.map((p) => ({ ...p, proof: null })),
    payLinks: Object.fromEntries(order.payments.filter((p) => p.method === "stripe").map((p) => [p.publicId, payUrlFor(p.publicId)])),
    payMessages,
    now,
    claimContexts,
    canCheck: canCharge,
    canRefund: perms.financeRefund,
    canCharge: canCharge && hasStripeCustomer,
  };
}

/** Visible running plans of this customer in the same food category, excluding `excludeOrderId`. */
async function loadOtherPlans(
  db: Db,
  userId: string,
  foodCategory: string,
  excludeOrderId: string,
  visible: Visible,
) {
  if (noVisibleOrgs(visible)) return [];
  const live = await db
    .select({
      id: s.orders.id,
      publicId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      startDate: s.orders.startDate,
      durationWeeks: s.orders.durationWeeks,
      tiffinCount: s.orders.tiffinCount,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(
      eq(s.orders.userId, userId),
      eq(s.plans.foodCategory, foodCategory),
      orderStatusIn(RUNNING),
      ne(s.orders.id, excludeOrderId),
      orgScope(s.orders.organizationId, visible),
    ))
    .orderBy(s.orders.startDate);
  if (live.length === 0) return [];
  const ends = await reservedEndDatesExclusive(db, live);
  const lasts = (await Promise.all(
    chunks(live.map((o) => o.id)).map((c) =>
      db
        .select({ orderId: s.deliveries.orderId, last: sql<string>`max(${s.deliveries.deliveryDate})` })
        .from(s.deliveries)
        .where(and(inArray(s.deliveries.orderId, c), eq(s.deliveries.status, "scheduled")))
        .groupBy(s.deliveries.orderId),
    ),
  )).flat();
  const lastById = new Map(lasts.map((r) => [r.orderId, r.last]));
  return live.map((o) => {
    const lastDay = new Date(ends.get(o.id)!);
    lastDay.setUTCDate(lastDay.getUTCDate() - 1);
    return {
      publicId: o.publicId,
      deploymentId: o.deploymentId,
      startDate: o.startDate,
      lastDay: utcIso(lastDay),
      lastDelivery: lastById.get(o.id) ?? null,
      tiffinCount: o.tiffinCount,
    };
  });
}

/** Null for an unknown order or one outside the viewer's clients. */
export async function orderDetailData(
  db: Db,
  id: string,
  visible: Visible,
  perms: OrderDetailPerms,
  opts: OrderDetailOpts,
) {
  const now = opts.now ?? Date.now();
  const settingsP = getAppSettingsD1(db, now);
  let order: LoadedOrder;
  try {
    order = await readOrder(db, id, visible, opts.proofView);
  } catch (e) {
    void settingsP.catch(() => {});
    if (e instanceof NotFoundError) return null;
    throw e;
  }

  const deps = d1CalendarDeps(db);
  if (inOrderStatuses(RUNNING, order.status)) await lapseElapsedPausesSafe(db, order.id, deps, now);

  const [activities, settings, planRow, customer, paymentCfg, deliveryRows, zone, lookOutBy] = await Promise.all([
    listOrderActivities(db, order.id, visible, { finance: perms.financeRead }),
    settingsP,
    db
      .select({
        foodCategory: s.plans.foodCategory,
        planType: s.plans.planType,
        tagLabel: s.plans.tagLabel,
        tagColor: s.plans.tagColor,
      })
      .from(s.plans)
      .where(eq(s.plans.id, order.planId))
      .limit(1)
      .then((r) => r[0]),
    order.userId != null
      ? db
          .select({
            publicId: s.users.id,
            name: s.users.name,
            email: s.users.email,
            phone: s.users.phone,
            stripeCustomerId: s.users.stripeCustomerId,
          })
          .from(s.users)
          .where(eq(s.users.id, order.userId))
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    getPaymentConfig(db),
    listDeliveries(db, order.id, visible),
    order.zoneId != null
      ? db.select({ name: s.deliveryZones.name }).from(s.deliveryZones).where(eq(s.deliveryZones.id, order.zoneId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve<{ name: string } | null>(null),
    order.lookOutBy != null
      ? db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, order.lookOutBy)).limit(1).then((r) => r[0]?.name ?? null)
      : Promise.resolve(null),
  ]);

  const foodCategory = planRow?.foodCategory ?? "tiffin";
  const settingsToday = zonedDateIso(now, settings.timezone);
  const fullyPaused = inOrderStatuses(RUNNING, order.status) && (await isOrderFullyPaused(db, order.id, settingsToday, now));
  const optimoRows = deliveryRows
    .filter((r) => r.deliveryDate >= settingsToday && r.status !== "cancelled")
    .map((r) => ({
      publicId: r.id,
      deliveryDate: r.deliveryDate,
      status: r.status,
      routeDriverName: r.routeDriverName,
      routeSyncedAt: r.routeSyncedAt,
    }));

  const migratedWaiting = isWordpressImport(order) && order.status === "pending";
  const ended = order.status === "completed" || order.status === "cancelled";
  const running = inOrderStatuses(RUNNING, order.status);
  const catalogP = loadCatalogSnapshotD1(db, settings, order.organizationId, now);

  const [categoryRows, catalogSnapshot, sub, [startBlocker, startResetReason], otherPlanEnd, endedCounts, otherPlans, holds] = await Promise.all([
    forFoodCategory(db, foodCategory),
    catalogP,
    loadDeliveries(db, order, planRow, fullyPaused, settings, catalogP, perms, opts.week, now),
    migratedWaiting
      ? (["Use Start plan to set when this WordPress plan begins", null] as const)
      : Promise.all([
          startChangeBlocker(db, order.id, order.status, true, now),
          startChangeBlocker(db, order.id, order.status, false, now),
        ]).then(([hard, any]) => [hard, hard ? null : any] as const),
    order.userId != null ? earliestNewPlanStart(db, order.userId, foodCategory, order.id) : null,
    ended ? orderTiffinCounts(db, order.id) : null,
    order.userId != null ? loadOtherPlans(db, order.userId, foodCategory, order.id, visible) : [],
    running
      ? Promise.all([getPauseUsage(db, order.id), getPauseLimitsForDisplay(db, order.id)]).then(([u, l]) => ({
          daysUsed: u.daysUsed,
          maxDays: l.maxPauseDaysTotal,
        }))
      : null,
  ]);

  const categoryLabels = Object.fromEntries(categoryRows.map((c) => [c.key, c.label]));
  const checkoutMethodId = (order.pricingSnapshot as { paymentMethodId?: string } | null)?.paymentMethodId;
  const checkoutMethodLabel = checkoutMethodId
    ? findMethod(paymentCfg, checkoutMethodId)?.label ?? checkoutMethodId
    : null;

  const counts = sub.week?.plan.counts ?? endedCounts;
  const next = deliveryRows
    .filter((r) => r.deliveryDate >= settingsToday && r.status === "scheduled" && r.optimoCompletionStatus !== "success"
      && r.tiffinUnits > 0 && r.mergedIntoDeliveryId == null)
    .sort((x, y) => x.deliveryDate.localeCompare(y.deliveryDate))[0];
  const paid = order.payments
    .filter((p) => inStatuses(PAID, p.status))
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const due = Math.max(Number(order.total) - paid, 0);
  const toReview = perms.financeRead ? order.payments.filter((p) => p.status === "pending_verification").length : 0;
  const pendingPay = perms.financeRead ? order.payments.find((p) => p.status === "pending_verification") : undefined;
  const displayStatus = orderDisplayStatus(order.status, order.payments.filter((p) => !p.addonRequest).map((p) => p.status));

  const migratedPending = order.status === "pending" && isWordpressImport(order);
  const addonOptions = mealSizeAddons(catalogSnapshot).map((a) => ({
    key: a.key,
    name: a.name,
    pricePerTiffin: a.pricePerTiffin,
    maxQty: a.maxQty,
    existingQty: order.addons.filter((x) => x.key === a.key).reduce((sum, x) => sum + x.qty, 0),
  }));
  const addonMethods = enabledMethods(paymentCfg)
    .filter((m) => m.id !== "simulated")
    .map((m) => ({ id: m.id, label: m.label, requireProof: m.requireProof === true }));
  const customMealSize = catalogSnapshot.mealSizes.find((m) => m.id === (order.mealSizeId as unknown as bigint))?.custom === true;
  const canAddAddons = order.trialLength == null && !customMealSize && inOrderStatuses(RUNNING, order.status)
    && canTakeAddonPayment(order, order.payments, now) == null;
  const frequencyRow = catalogSnapshot.frequencies.find((f) => f.id === (order.frequencyId as unknown as bigint));
  const frequencyKey = frequencyRow?.key ?? null;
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
  const startToday = orderToday(settings, foodCategory, now);
  const calendarToday = appToday(settings.timezone, undefined, now);
  const startDate = {
    blockedReason: startBlocker,
    resetReason: startResetReason,
    pastCutoff: startResetReason === START_PAST_CUTOFF,
    orderId: order.id,
    startDate: order.startDate,
    minDate: order.trialLength != null ? earliestTrialIso(startToday, startDays) : addDaysIso(utcIso(startToday), 1),
    forceMinDate: order.trialLength != null ? earliestTrialIso(calendarToday, startDays) : addDaysIso(utcIso(calendarToday), 1),
    otherPlanEnd,
    allowedDays: startDays,
  };

  const deliveryRow = isWordpressImport(order) ? catalogSnapshot.frequencies.find((f) => f.key === "5_day") ?? frequencyRow : frequencyRow;
  const quantity = isQuantityOrder(order);
  const canEditEating = !quantity && frequencyRow != null && order.trialLength == null
    && inOrderStatuses(ONGOING, order.status);
  const eating = canEditEating
    ? {
        orderId: order.id,
        eatingDays: (order.eatingDays as DayOfWeek[] | null) ?? planDeliveryDays(order, { key: frequencyRow.key, weekdays: frequencyRow.weekdays as DayOfWeek[] | null }),
        deliveryDays: orderDeliveryDays({ frequencyKey: deliveryRow!.key, weekdays: deliveryRow!.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }),
        toFiveDay: deliveryRow !== frequencyRow,
        servesWeekends: catalogSnapshot.mealSizes.find((m) => m.id === (order.mealSizeId as unknown as bigint))?.servesWeekends ?? true,
        mealDays: counts?.mealDays ?? null,
        bounds: { min: settings.minTiffinsPerWeek, max: settings.maxTiffinsPerWeek },
      }
    : null;

  const compensated = new Set(deliveryRows.map((r) => r.complimentaryForDeliveryId).filter((cid) => cid != null).map(String));
  const unconfirmed = order.status === "completed"
    ? deliveryRows.filter((r) => r.status === "scheduled" && r.deliveryDate < settingsToday && r.optimoCompletionStatus !== "success"
      && r.tiffinUnits > 0 && r.mergedIntoDeliveryId == null && !compensated.has(String(r.id)))
    : [];
  const unconfirmedUnits = unconfirmed.reduce((n, r) => n + r.tiffinUnits, 0);

  const lastTiffin = deliveryRows.filter((r) => r.status !== "cancelled").map((r) => r.deliveryDate).sort().at(-1) ?? null;
  const cancelledAt = activities.find((a) => a.type === "cancelled")?.createdAt;
  const unpaidRenewal = perms.financeRead ? await findUnpaidRenewal(db, order, visible) : null;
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
    money: perms.financeRead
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

  const canGiveFree = !quantity && perms.orderManage
    && complimentaryBlocker(order.status, order.payments.filter((p) => !p.addonRequest).map((p) => p.status)) == null;
  const [ownerRow, mayReassign] = await Promise.all([
    order.currentOwner
      ? db.select({ publicId: s.users.id, name: s.users.name }).from(s.users).where(eq(s.users.id, order.currentOwner)).limit(1).then((r) => r[0] ?? null)
      : null,
    Promise.resolve(canReassign(perms.memberUpdate)),
  ]);
  const staffOptions = mayReassign ? await listAssignableStaff(db, visible, order.organizationId) : [];

  let complimentary = null;
  if (canGiveFree) {
    const missedOptions = deliveryRows
      .filter((r) => r.deliveryDate <= settingsToday && r.status !== "cancelled" && r.mergedIntoDeliveryId == null && !compensated.has(String(r.id)))
      .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate))
      .map((r) => ({ publicId: r.id, label: `${humanDate(r.deliveryDate)} · ${deliveryStateLabel(r)}` }));
    complimentary = {
      orderId: order.id,
      ended: order.status === "completed",
      minDate: addDaysIso(utcIso(startToday), 1),
      allowedDays: ((order.trialLength != null && order.trialWeekdays?.length ? order.trialWeekdays : counts?.deliveryWeekdays) ?? []).filter((d) => dayAllowed(d as DayOfWeek, counts?.mealDays)),
      otherPlanEnd,
      missed: missedOptions,
      initialForId: opts.free ?? null,
    };
  }

  const status = order.status;
  const page = {
    publicId: order.id,
    deploymentId: order.deploymentId,
    fullName: order.fullName,
    planName: order.planName,
    mealSizeName: order.mealSizeName,
    startDate: order.startDate,
    tiffinCount: order.tiffinCount,
    trial: order.trialLength != null,
    currency: settings.currency,
    timezone: settings.timezone,
    receiptHref: receiptPath(order.id),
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
      order: overviewOrder({ ...order, publicId: order.id }),
      customer: customer ? { publicId: customer.publicId, name: customer.name, email: customer.email, phone: customer.phone } : null,
      zoneName: zone?.name ?? null,
      categoryLabels,
    },
    deliveries: { data: sub, routing: sub.paymentReview ? [] : optimoRows },
    payments: perms.financeRead
      ? await paymentsData(db, order, visible, paymentCfg, perms, {
          currency: settings.currency,
          timezone: settings.timezone,
          checkoutMethodLabel,
          hasStripeCustomer: !!customer?.stripeCustomerId,
          now,
          payOrigin: opts.payOrigin,
        })
      : null,
    activities: activities.map(({ createdBy, deliveryId: _deliveryId, ...a }) => ({ ...a, createdBy: createdBy != null ? (true as const) : null })),
  };
  return { orderId: order.id, payments: order.payments, page };
}

export type OrderDetailPageData = NonNullable<Awaited<ReturnType<typeof orderDetailData>>>["page"];
