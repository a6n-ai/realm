import { NotFoundError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import {
  makeupSourceIdsForOrder,
  myActiveSubscriptions,
  myAgendaDots,
  myCalendar,
  myDeliveries,
  myEndedPlan,
  myPausePanel,
  myRenewalWindow,
  myRenewalWindows,
  mySubscriptionsSummary,
  mySubscriptionWindows,
  myTiffinCounts,
  myWaitlistedSubscriptions,
  orderTiffinCounts,
} from "../customer-deliveries.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({
    timezone: "UTC",
    cutoffHour: 17,
    defaultMaxPauses: 3,
    defaultMaxPauseDaysTotal: 10,
    defaultMaxPauseStretchDays: 5,
  } as never);
});
afterAll(async () => {
  bindDbForTests(null);
  await h.close();
});

let seq = 0;
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(seq += 1)}`;

describe("customer-deliveries.service.d1", () => {
  it("scopes 2 plans (active + future-dated) with paused/skipped/scheduled/delivered rows, counts, hold days, renewal window, and isolates strangers", async () => {
    const NOW = Date.UTC(2030, 0, 8, 12, 0, 0);
    const TODAY = "2030-01-08";

    const seeded = await seedOrder(h.db, "active");
    const { order: activeOrder, org, user } = seeded;
    await h.db.update(s.orders).set({
      startDate: "2030-01-07",
      durationWeeks: 1,
      tiffinCount: 5,
      complimentaryTiffins: 1,
    }).where(eq(s.orders.id, activeOrder.id));

    const [futureOrder] = await h.db.insert(s.orders).values({
      userId: user.id,
      organizationId: org.id,
      planId: activeOrder.planId,
      mealSizeId: activeOrder.mealSizeId,
      frequencyId: activeOrder.frequencyId,
      status: "active",
      durationWeeks: 1,
      startDate: "2030-01-14",
      tiffinCount: 3,
      perTiffinPrice: "10.00",
      pricingSnapshot: {},
      total: "30.00",
      deploymentId: uid("dep"),
      fullName: "Test",
      addressLine: "1 Main",
      city: "Calgary",
      postalCode: "T2T2T2",
    } as never).returning();

    const activeDeliveries = await h.db.insert(s.deliveries).values([
      // Delivered
      { orderId: activeOrder.id, organizationId: org.id, deliveryDate: "2030-01-07", status: "scheduled", cutoffAt: Date.UTC(2030, 0, 6, 17), tiffinUnits: 1, coversDates: ["2030-01-07"], optimoCompletionStatus: "success" },
      // Paused (cutoff in future so myActiveSubscriptions keeps it paused)
      { orderId: activeOrder.id, organizationId: org.id, deliveryDate: "2030-01-08", status: "paused", cutoffAt: Date.UTC(2030, 0, 9, 17), tiffinUnits: 1, coversDates: ["2030-01-08"] },
      // Skipped (lapsed hold)
      { orderId: activeOrder.id, organizationId: org.id, deliveryDate: "2030-01-09", status: "skipped", cutoffAt: Date.UTC(2030, 0, 7, 17), tiffinUnits: 1, coversDates: ["2030-01-09"] },
      // Scheduled (route pushed)
      { orderId: activeOrder.id, organizationId: org.id, deliveryDate: "2030-01-10", status: "scheduled", cutoffAt: Date.UTC(2030, 0, 9, 17), tiffinUnits: 1, coversDates: ["2030-01-10"] },
      // Scheduled (complimentary)
      { orderId: activeOrder.id, organizationId: org.id, deliveryDate: "2030-01-11", status: "scheduled", cutoffAt: Date.UTC(2030, 0, 10, 17), tiffinUnits: 1, coversDates: ["2030-01-11"], complimentaryNote: "Bonus" },
    ] as never).returning();

    const thuDelivery = activeDeliveries.find((d) => d.deliveryDate === "2030-01-10")!;
    await h.db.insert(s.orderActivities).values({
      orderId: activeOrder.id,
      organizationId: org.id,
      deliveryId: thuDelivery.id,
      type: "route_pushed",
    } as never);

    await h.db.insert(s.subscriptionPauses).values({
      orderId: activeOrder.id,
      organizationId: org.id,
      fromDate: "2030-01-08",
      untilDate: "2030-01-09",
      deliveryDates: ["2030-01-08", "2030-01-09"],
      releasedDates: [],
      resumedAt: new Date(NOW),
    } as never);

    await h.db.insert(s.deliveries).values([
      { orderId: futureOrder!.id, organizationId: org.id, deliveryDate: "2030-01-14", status: "scheduled", cutoffAt: Date.UTC(2030, 0, 13, 17), tiffinUnits: 1, coversDates: ["2030-01-14"] },
      { orderId: futureOrder!.id, organizationId: org.id, deliveryDate: "2030-01-15", status: "scheduled", cutoffAt: Date.UTC(2030, 0, 14, 17), tiffinUnits: 1, coversDates: ["2030-01-15"] },
      { orderId: futureOrder!.id, organizationId: org.id, deliveryDate: "2030-01-16", status: "scheduled", cutoffAt: Date.UTC(2030, 0, 15, 17), tiffinUnits: 1, coversDates: ["2030-01-16"] },
    ] as never);

    // Another customer's order + delivery on the same dates must never leak.
    const stranger = await seedOrder(h.db, "active");
    await h.db.insert(s.deliveries).values({
      orderId: stranger.order.id,
      organizationId: stranger.org.id,
      deliveryDate: "2030-01-08",
      status: "scheduled",
      cutoffAt: Date.UTC(2030, 0, 7, 17),
      tiffinUnits: 1,
    } as never);

    // Subscriptions
    const subs = await myActiveSubscriptions(h.db, user.id, NOW);
    expect(subs.map((x) => x.publicId).sort()).toEqual([activeOrder.id, futureOrder!.id].sort());
    expect(subs.every((x) => x.fullyPaused === false)).toBe(true);

    // Subscription windows across both plans
    const windows = await mySubscriptionWindows(h.db, user.id, TODAY);
    expect(windows).toEqual({
      [activeOrder.id]: { first: "2030-01-07", last: "2030-01-11", next: "2030-01-08" },
      [futureOrder!.id]: { first: "2030-01-14", last: "2030-01-16", next: "2030-01-14" },
    });

    // Deliveries + planType filter + routePushed + lapsedPause
    const allDeliveries = await myDeliveries(h.db, user.id, "2030-01-01", "2030-01-31");
    expect(allDeliveries).toHaveLength(8);
    expect(allDeliveries.every((d) => d.orderPublicId !== stranger.order.id)).toBe(true);
    expect(allDeliveries.find((d) => d.deliveryDate === "2030-01-10")?.routePushed).toBe(true);
    expect(allDeliveries.find((d) => d.deliveryDate === "2030-01-11")?.routePushed).toBe(false);
    expect(allDeliveries.find((d) => d.deliveryDate === "2030-01-09")?.lapsedPause).toBe(true);
    expect(await myDeliveries(h.db, user.id, "2030-01-01", "2030-01-31", "healthy")).toEqual([]);
    expect(await myDeliveries(h.db, user.id, "2030-01-01", "2030-01-31", "tiffin")).toHaveLength(8);

    // Agenda dots
    const dots = await myAgendaDots(h.db, user.id, "2030-01-07", "2030-01-16");
    expect(dots["2030-01-08"]?.map((d) => d.orderId)).toEqual([activeOrder.id]);
    expect(dots["2030-01-09"]?.[0]).toMatchObject({ status: "skipped", lapsedPause: true, truck: true });
    expect(dots["2030-01-14"]?.[0]).toMatchObject({ orderId: futureOrder!.id, status: "scheduled", truck: true });

    // Tiffin counts (total = 5 + 1 = 6, delivered = 1, remaining = 5, scheduled = 2, unscheduled = 3)
    const counts = await myTiffinCounts(h.db, user.id, activeOrder.id);
    expect(counts).toMatchObject({
      total: 6,
      complimentary: 1,
      delivered: 1,
      remaining: 5,
      scheduled: 2,
      unscheduled: 3,
      persons: 1,
      lastDeliveryDate: "2030-01-11",
    });
    expect(await orderTiffinCounts(h.db, activeOrder.id)).toEqual(counts);

    // Hold days (pause panel) + IDOR checks
    const panel = await myPausePanel(h.db, user.id, activeOrder.id);
    expect(panel).toEqual({
      limits: { maxPauses: 3, maxPauseDaysTotal: 10, maxPauseStretchDays: 5 },
      usage: { count: 1, daysUsed: 2, hasOpenPause: false },
    });
    await expect(myTiffinCounts(h.db, stranger.user.id, activeOrder.id)).rejects.toThrow(NotFoundError);
    await expect(myPausePanel(h.db, stranger.user.id, activeOrder.id)).rejects.toThrow(NotFoundError);
    await expect(myTiffinCounts(h.db, user.id, "ord_missing")).rejects.toThrow(NotFoundError);

    // Renewal window: the latest running plan's last tiffin (the future one, 01-16) holds the band; a stranger and an unused category hold none.
    const win = await myRenewalWindow(h.db, user.id, "tiffin");
    expect(win.lastTiffin).toBe("2030-01-16");
    expect(win.earliestStart).toBe("2030-01-17");
    expect(await myRenewalWindows(h.db, user.id, ["tiffin", "tiffin"])).toEqual({ tiffin: win });
    // The stranger has a plan of their own: their window is theirs, never ours.
    expect((await myRenewalWindow(h.db, stranger.user.id, "tiffin")).lastTiffin).not.toBe("2030-01-16");
    expect(await myRenewalWindow(h.db, user.id, "no_such_category")).toEqual({ earliestStart: null, lastTiffin: null });
    expect(await myRenewalWindows(h.db, user.id, [])).toEqual({});
  });

  it("covers waitlisted/pending payments, rejected hiding, fullyPaused, lapsed-on-read, ended WordPress plan, and summary", async () => {
    const NOW = Date.UTC(2030, 2, 10, 12, 0, 0);
    const base = await seedOrder(h.db, "active");
    const { org, user } = base;

    // Active order with a paused day past cutoff -> lapses to skipped on read, leaving no future scheduled day -> fullyPaused: false (only paused-past-cutoff existed)
    const [strandedDelivery] = await h.db.insert(s.deliveries).values({
      orderId: base.order.id,
      organizationId: org.id,
      deliveryDate: "2030-03-09",
      status: "paused",
      cutoffAt: NOW - 10_000,
      tiffinUnits: 1,
    } as never).returning();

    // Second active order that IS fully paused (future paused day, no scheduled >= today)
    const [fullyPausedOrder] = await h.db.insert(s.orders).values({
      userId: user.id,
      organizationId: org.id,
      planId: base.order.planId,
      mealSizeId: base.order.mealSizeId,
      frequencyId: base.order.frequencyId,
      status: "active",
      durationWeeks: 1,
      startDate: "2030-03-11",
      tiffinCount: 1,
      perTiffinPrice: "10.00",
      pricingSnapshot: {},
      total: "10.00",
      deploymentId: uid("fp"),
      fullName: "Test",
      addressLine: "1 Main",
      city: "Calgary",
      postalCode: "T2T2T2",
    } as never).returning();
    await h.db.insert(s.deliveries).values({
      orderId: fullyPausedOrder!.id,
      organizationId: org.id,
      deliveryDate: "2030-03-12",
      status: "paused",
      cutoffAt: NOW + 86_400_000,
      tiffinUnits: 1,
    } as never);

    // Rejected active order -> hidden from customer lists
    const [rejectedOrder] = await h.db.insert(s.orders).values({
      userId: user.id,
      organizationId: org.id,
      planId: base.order.planId,
      mealSizeId: base.order.mealSizeId,
      frequencyId: base.order.frequencyId,
      status: "active",
      durationWeeks: 1,
      startDate: "2030-03-15",
      tiffinCount: 1,
      perTiffinPrice: "10.00",
      pricingSnapshot: {},
      total: "10.00",
      deploymentId: uid("rej"),
      fullName: "Test",
      addressLine: "1 Main",
      city: "Calgary",
      postalCode: "T2T2T2",
    } as never).returning();
    await h.db.insert(s.payments).values({
      orderId: rejectedOrder!.id,
      organizationId: org.id,
      method: "etransfer",
      status: "rejected",
      amount: "10.00",
    } as never);

    // Waitlisted + pending Stripe orders (unexpired vs expired)
    const [waitlistedOrder, pendingOrder] = await h.db.insert(s.orders).values([
      {
        userId: user.id, organizationId: org.id, planId: base.order.planId, mealSizeId: base.order.mealSizeId, frequencyId: base.order.frequencyId,
        status: "waitlisted", durationWeeks: 1, startDate: "2030-03-20", tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00",
        deploymentId: uid("wl"), fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
      },
      {
        userId: user.id, organizationId: org.id, planId: base.order.planId, mealSizeId: base.order.mealSizeId, frequencyId: base.order.frequencyId,
        status: "pending", durationWeeks: 1, startDate: "2030-03-25", tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00",
        deploymentId: uid("pnd"), fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
      },
    ] as never).returning();

    const [payExpired] = await h.db.insert(s.payments).values({
      orderId: pendingOrder!.id,
      organizationId: org.id,
      method: "stripe",
      status: "awaiting_payment",
      amount: "50.00",
      expiresAt: NOW - 1000,
    } as never).returning();

    // Ended plans: newer cancelled with 0 delivered (skipped), older completed WordPress plan with 1 delivered + correction activity
    const [wpEnded, emptyCancelled] = await h.db.insert(s.orders).values([
      {
        userId: user.id, organizationId: org.id, planId: base.order.planId, mealSizeId: base.order.mealSizeId, frequencyId: base.order.frequencyId,
        status: "completed", durationWeeks: 1, startDate: "2030-02-01", tiffinCount: 4, complimentaryTiffins: 1, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "40.00",
        deploymentId: `wc-${uid("wp")}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
        updatedAt: NOW - 5000,
      },
      {
        userId: user.id, organizationId: org.id, planId: base.order.planId, mealSizeId: base.order.mealSizeId, frequencyId: base.order.frequencyId,
        status: "cancelled", durationWeeks: 1, startDate: "2030-02-10", tiffinCount: 4, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "40.00",
        deploymentId: uid("canc"), fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
        updatedAt: NOW,
      },
    ] as never).returning();

    await h.db.insert(s.deliveries).values({
      orderId: wpEnded!.id,
      organizationId: org.id,
      deliveryDate: "2030-02-03",
      status: "scheduled",
      cutoffAt: Date.UTC(2030, 1, 2, 17),
      tiffinUnits: 2,
      optimoCompletionStatus: "success",
    } as never);
    await h.db.insert(s.orderActivities).values({
      orderId: wpEnded!.id,
      organizationId: org.id,
      type: "note",
      note: "WordPress balance correction: adjusted",
    } as never);

    // Stranger waitlisted order must not appear
    const stranger = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ status: "waitlisted" }).where(eq(s.orders.id, stranger.order.id));

    const activeSubs = await myActiveSubscriptions(h.db, user.id, NOW);
    expect(activeSubs.map((x) => x.publicId).sort()).toEqual([base.order.id, fullyPausedOrder!.id].sort());
    expect(activeSubs.find((x) => x.publicId === fullyPausedOrder!.id)?.fullyPaused).toBe(true);
    const [lapsedRow] = await h.db.select({ status: s.deliveries.status }).from(s.deliveries).where(eq(s.deliveries.id, strandedDelivery!.id));
    expect(lapsedRow!.status).toBe("skipped");

    const waitlisted = await myWaitlistedSubscriptions(h.db, user.id, NOW);
    expect(waitlisted.map((w) => w.publicId).sort()).toEqual([waitlistedOrder!.id, pendingOrder!.id].sort());
    expect(waitlisted.find((w) => w.publicId === waitlistedOrder!.id)?.pay).toBeNull();
    expect(waitlisted.find((w) => w.publicId === pendingOrder!.id)?.pay).toEqual({ publicId: payExpired!.id, expired: true });

    const ended = await myEndedPlan(h.db, user.id);
    expect(ended).toMatchObject({
      publicId: wpEnded!.id,
      status: "completed",
      corrected: true,
      total: 5,
      delivered: 2,
      deliveredDates: ["2030-02-03"],
    });
    expect(emptyCancelled!.id).toBeTruthy();

    const summary = await mySubscriptionsSummary(h.db, user.id);
    expect(summary.some((sRow) => sRow.publicId === rejectedOrder!.id)).toBe(false);
    expect(summary.find((sRow) => sRow.publicId === pendingOrder!.id)?.status).toBe("payment_review");
    expect(summary.find((sRow) => sRow.publicId === wpEnded!.id)?.status).toBe("completed");
  });

  it("resolves calendar meals, options, carried meals, swaps, extras, holidays, makeup sources, and rejects unauthorized callers", async () => {
    const k = uid("cal");
    const NOW = Date.UTC(2030, 3, 7, 12, 0, 0);
    const seeded = await seedOrder(h.db, "active");
    const { order, org, user } = seeded;
    const stranger = await seedOrder(h.db, "active");

    const [cat] = await h.db.insert(s.dishCategories).values({
      key: `sabzi_${k}`,
      label: "Sabzi",
      enabled: true,
      selectable: true,
      sortOrder: 1,
    } as never).returning();
    await h.db.insert(s.categoryPlans).values({ categoryId: cat!.id, planId: order.planId } as never);
    await h.db.insert(s.mealSizeItems).values({
      mealSizeId: order.mealSizeId,
      planId: order.planId,
      name: "Sabzi",
      category: cat!.key,
      tuAmount: "1.00",
      sortOrder: 1,
    } as never);
    await h.db.update(s.orders).set({
      categoryCounts: { [cat!.key]: 1 },
      startDate: "2030-04-08",
    }).where(eq(s.orders.id, order.id));

    const [dishA, dishB] = await h.db.insert(s.dishes).values([
      { name: `Paneer_${k}`, planId: order.planId, category: cat!.key },
      { name: `Aloo_${k}`, planId: order.planId, category: cat!.key },
    ] as never).returning();

    const [week] = await h.db.insert(s.menuWeeks).values({
      weekStart: "2030-04-08",
      foodCategory: "tiffin",
      status: "released",
      orderCutoff: Date.UTC(2030, 3, 7, 17),
      organizationId: org.id,
    } as never).returning();

    await h.db.insert(s.menuItems).values([
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: cat!.id, dishId: dishA!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: cat!.id, dishId: dishB!.id, isDefault: false, position: 2 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: cat!.id, dishId: dishB!.id, isDefault: true, position: 1 },
    ] as never);

    const [holiday] = await h.db.insert(s.holidays).values({
      organizationId: org.id,
      date: "2030-04-10",
      name: "Spring Break",
    } as never).returning();

    const [skippedOrig] = await h.db.insert(s.deliveries).values({
      orderId: order.id,
      organizationId: org.id,
      deliveryDate: "2030-04-01",
      status: "skipped",
      cutoffAt: Date.UTC(2030, 2, 31, 17),
      tiffinUnits: 1,
    } as never).returning();

    const [monTrip, wedHoliday] = await h.db.insert(s.deliveries).values([
      {
        orderId: order.id,
        organizationId: org.id,
        deliveryDate: "2030-04-08",
        status: "scheduled",
        cutoffAt: Date.UTC(2030, 3, 7, 17),
        tiffinUnits: 3,
        coversDates: ["2030-04-08", "2030-04-09"],
        makeupForDeliveryId: skippedOrig!.id,
      },
      {
        orderId: order.id,
        organizationId: org.id,
        deliveryDate: "2030-04-10",
        status: "paused",
        cutoffAt: Date.UTC(2030, 3, 9, 17),
        tiffinUnits: 1,
        holidayId: holiday!.id,
      },
    ] as never).returning();

    await h.db.insert(s.deliveryExtraTiffins).values({
      deliveryId: monTrip!.id,
      eatDate: "2030-04-09",
      organizationId: org.id,
    } as never);

    await expect(myCalendar(h.db, stranger.user.id, order.id, { from: "2030-04-08", until: "2030-04-14" }, NOW)).rejects.toThrow(NotFoundError);

    const days = await myCalendar(h.db, user.id, order.id, { from: "2030-04-08", until: "2030-04-14" }, NOW);
    expect(days).toHaveLength(2);

    const mon = days.find((d) => d.date === "2030-04-08")!;
    expect(mon).toMatchObject({
      status: "scheduled",
      locked: false,
      isMakeup: true,
      menuWeekId: week!.id,
      units: 3,
      covers: ["2030-04-08", "2030-04-09"],
      extras: ["2030-04-09"],
      coversLabel: "Covers Mon + Tue",
      coverCount: 2,
    });
    expect(mon.meal?.[0]?.picks[0]?.name).toBe(dishA!.name);
    expect(mon.options.map((o) => o.name)).toEqual([dishA!.name, dishB!.name]);
    expect(mon.carriedMeals?.["2030-04-09"]?.[0]?.picks[0]?.name).toBe(dishB!.name);

    const wed = days.find((d) => d.date === "2030-04-10")!;
    expect(wed).toMatchObject({
      status: "paused",
      holidayName: "Spring Break",
    });
    expect(wedHoliday!.id).toBeTruthy();

    const makeups = await makeupSourceIdsForOrder(h.db, order.id);
    expect(makeups.get(skippedOrig!.id)).toBe("2030-04-08");
  });
});
