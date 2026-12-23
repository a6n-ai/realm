import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { createOrderD1 } from "../create-order.d1";
import { createOrderDepsD1 } from "../create-order.wiring.d1";

const NOW = Date.UTC(2029, 11, 1);
let h: Awaited<ReturnType<typeof openD1>>;
let k: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  k = Math.random().toString(36).slice(2, 8);
  const [org] = await h.db.insert(s.organization).values({ name: `Org ${k}`, clientCode: `c${k}` } as never).returning();
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD", defaultCountry: "CA" } as never);
  const [plan] = await h.db.insert(s.plans).values({ key: `p${k}`, name: "Plan", foodCategory: "tiffin" } as never).returning();
  const [size] = await h.db.insert(s.mealSizes).values({ key: `s${k}`, name: "Size", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
  const [slot] = await h.db.insert(s.dishCategories).values({ key: `lunch${k}`, label: "Lunch", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values({ categoryId: slot!.id, planId: plan!.id } as never);
  await h.db.insert(s.mealSizeItems).values({ mealSizeId: size!.id, planId: plan!.id, name: "Roti", category: `lunch${k}`, tuAmount: "1.00" } as never);
  await h.db.insert(s.deliveryFrequencies).values({ key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"] } as never);
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }, { key: "manual", label: "Manual" }] as never);
  await h.db.insert(s.durationPackages).values({ weeks: 1 } as never);
  await h.db.insert(s.deliveryZones).values({ name: "Z", postalPrefixes: ["T2T"], active: true, organizationId: org!.id } as never);
  (globalThis as { __org?: string }).__org = org!.id;
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const outside = () => ({
  production: false,
  stripeRuntime: async () => null,
  organizationId: async () => (globalThis as { __org?: string }).__org ?? null,
  unpaid: { cancelOrder: async () => {}, cancelOpenIntent: async () => "none" as const },
  metaPurchase: () => {},
  log: { error: () => {} },
  now: () => NOW,
  geocode: async () => null,
});

describe("createOrderD1 on the real D1 wiring", () => {
  it("places a paid order from rows in the database alone: catalog, zone, settings and calendar all read from D1", async () => {
    const r = await createOrderD1(h.db, createOrderDepsD1(h.db, outside()), {
      planKey: `p${k}`,
      selections: { mealSizeId: (await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, `s${k}`)))[0]!.id, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2029-12-10" },
      contact: { fullName: "Asha Rao", phone: "+14035551234", email: `a${k}@example.com`, addressLine: "1 Main St", city: "Calgary", postalCode: "T2T 2T2" },
    } as never);
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, r.publicId));
    expect(o).toMatchObject({ status: "active", organizationId: (globalThis as { __org?: string }).__org });
    expect(o!.zoneId).toBeTruthy();
    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, o!.id));
    expect(rows).toHaveLength(5);
    const [inq] = await h.db.select().from(s.inquiries).where(eq(s.inquiries.currentOrderId, o!.id));
    expect(inq).toMatchObject({ stage: "converted", subStatus: "took_plan", customerId: o!.userId, email: `a${k}@example.com` });
  });

  it("an address no zone serves is waitlisted", async () => {
    const r = await createOrderD1(h.db, createOrderDepsD1(h.db, outside()), {
      planKey: `p${k}`,
      selections: { mealSizeId: (await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, `s${k}`)))[0]!.id, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2029-12-10" },
      contact: { fullName: "Ben Roy", phone: "+16045551234", email: `b${k}@example.com`, addressLine: "9 Far St", city: "Vancouver", postalCode: "V6B 1A1" },
    } as never);
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, r.publicId));
    expect(o).toMatchObject({ status: "waitlisted", zoneId: null });
  });

  it("a trial is quoted from the trial settings in the database: two tiffins on the next two send days", async () => {
    const [plan] = await h.db.select().from(s.plans).where(eq(s.plans.key, `p${k}`));
    const [freq] = await h.db.select().from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.key, "5_day"));
    const [trialSize] = await h.db.insert(s.mealSizes).values({ key: `t${k}`, name: "Trial", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", trial: true } as never).returning();
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: trialSize!.id, planId: plan!.id, name: "Roti", category: `lunch${k}`, tuAmount: "1.00" } as never);
    await h.db.insert(s.trialSettings).values({ foodCategory: "tiffin", deliveryFrequencyId: freq!.id, maxDays: 3 } as never);
    const r = await createOrderD1(h.db, createOrderDepsD1(h.db, outside()), {
      planKey: `p${k}`,
      selections: { mealSizeId: trialSize!.id, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2029-12-10", trialDays: 2 },
      contact: { fullName: "Cy Ng", phone: "+14035559876", email: `c${k}@example.com`, addressLine: "2 Main St", city: "Calgary", postalCode: "T2T 2T2" },
    } as never);
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, r.publicId));
    expect(o).toMatchObject({ status: "active", tiffinCount: 2 });
    expect((await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, o!.id))).map((d) => d.deliveryDate).sort()).toEqual(["2029-12-10", "2029-12-11"]);
  });

  it("a cash order queues its confirmation mail in the same batch, once", async () => {
    await h.db.update(s.app).set({ paymentConfig: { methods: [{ id: "cash", kind: "manual", enabled: true, label: "Cash", taxes: [] }] } } as never);
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, `s${k}`));
    const r = await createOrderD1(h.db, createOrderDepsD1(h.db, outside()), {
      planKey: `p${k}`, paymentMethodId: "cash",
      selections: { mealSizeId: size!.id, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2029-12-17" },
      contact: { fullName: "Di Fox", phone: "+14035550101", email: `d${k}@example.com`, addressLine: "3 Main St", city: "Calgary", postalCode: "T2T 2T2" },
    } as never);
    await h.db.update(s.app).set({ paymentConfig: null } as never);
    const rows = await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.idempotencyKey, `order_created:${r.publicId}:email`));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event: "order_created", recipientEmail: `d${k}@example.com`, stream: "transactional", status: "pending" });
    expect(rows[0]!.payload).toMatchObject({ title: "Order received", event: "order_created", locale: "en" });
  });

  it("a no-rail order earns its coins on creation from the settings and coin rate in the database", async () => {
    await h.db.update(s.app).set({ coinEarnPct: 10 } as never);
    await h.db.insert(s.coinRate).values({ currency: "CAD", valuePerCoin: "0.0200" } as never);
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, `s${k}`));
    const r = await createOrderD1(h.db, createOrderDepsD1(h.db, outside()), {
      planKey: `p${k}`,
      selections: { mealSizeId: size!.id, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2029-12-24" },
      contact: { fullName: "Eli Park", phone: "+14035550202", email: `e${k}@example.com`, addressLine: "4 Main St", city: "Calgary", postalCode: "T2T 2T2" },
    } as never);
    const rows = await h.db.select().from(s.walletLedger).where(eq(s.walletLedger.orderId, r.publicId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ eventType: "order_activated" });
    expect(rows[0]!.coins).toBeGreaterThan(0);
  });
});
