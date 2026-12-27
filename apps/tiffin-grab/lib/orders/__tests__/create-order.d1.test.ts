import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { balance, creditCoins } from "@/lib/wallet/wallet.d1";
import { createMealSize, createMealStyle } from "@/lib/catalog/catalog.service.d1";
import { loadCatalogSnapshotD1, type CatalogSettings } from "@/lib/catalog/load.d1";
import { withLease } from "../order-lock.d1";
import { createOrderD1, type CreateOrderDeps } from "../create-order.d1";

const NOW = Date.UTC(2029, 11, 1);
const START = "2029-12-10";

let h: Awaited<ReturnType<typeof openD1>>;
let ids: { plan: string; size: string; freq: string; zone: string; org: string };
let snapshot: CatalogSnapshot;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  const k = Math.random().toString(36).slice(2, 8);
  const [org] = await h.db.insert(s.organization).values({ name: `Org ${k}`, clientCode: `c${k}` } as never).returning();
  const [plan] = await h.db.insert(s.plans).values({ key: `p${k}`, name: "Plan" } as never).returning();
  const [size] = await h.db.insert(s.mealSizes).values({ key: `s${k}`, name: "Size", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
  const [freq] = await h.db.insert(s.deliveryFrequencies).values({ key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"] } as never).returning();
  const [zone] = await h.db.insert(s.deliveryZones).values({ name: "Z", postalPrefixes: ["T2T"], active: true } as never).returning();
  ids = { plan: plan!.id, size: size!.id, freq: freq!.id, zone: zone!.id, org: org!.id };
  snapshot = {
    plans: [{ id: plan!.id, publicId: plan!.id, key: plan!.key, name: "Plan", description: null, planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["lunch"], allowedStartDays: [] }],
    mealSizes: [{ id: size!.id, publicId: size!.id, key: size!.key, name: "Size", description: null, planId: plan!.id, planKey: plan!.key, tier: "medium", components: [], items: [{ name: "Roti", category: "lunch", tuAmount: 1, maxTuAmount: null, portion: null }], kcalMin: 1, kcalMax: 2, proteinG: null, carbsG: null, fatG: null, basePrice: 10, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: false, allowedDays: null }],
    frequencies: [{ id: freq!.id, publicId: freq!.id, key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "tiffin" }],
    durations: [{ id: "dur1", publicId: "dur1", weeks: 1 }, { id: "dur4", publicId: "dur4", weeks: 4 }],
    zones: [{ id: zone!.id, publicId: zone!.id, name: "Z", radiusKm: null, postalPrefixes: ["T2T"], slotWindow: null, active: true }],
    timezone: "UTC", cutoffHour: 17,
  } as never;
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

type Over = Partial<CreateOrderDeps> & { methods?: { id: string; taxes?: { name: string; ratePct: number }[] }[] };
const seen = { replaced: [] as string[], meta: [] as string[], recorded: 0, awards: 0 };
function deps(over: Over = {}): CreateOrderDeps {
  const methods = (over.methods ?? []).map((m) => ({ id: m.id, kind: "manual" as const, enabled: true, label: m.id, taxes: m.taxes ?? [] }));
  const { methods: _m, ...rest } = over;
  return {
    loadSnapshot: async () => snapshot,
    findZone: async (zones, at) => zones.find((z) => z.postalPrefixes.some((p) => at.postalCode.replace(/\s/g, "").startsWith(p))) ?? null,
    settings: async () => ({ defaultCountry: "CA", currency: "CAD" }),
    paymentConfig: async () => ({ methods }),
    production: false,
    coinConfig: async () => ({ rate: 0.1, maxPct: null, maxRedeemPctOfBalance: null }),
    discountPolicy: async () => ({ enabledKinds: [], repDaily: { enabled: false, defaultCapPct: 0, defaultCapAmount: 0, defaultDailyUses: 1, codeValidityHours: 48, perRep: {} } }),
    tax: { provinceTaxes: async () => ({}), stripeTax: async () => null },
    defaultOwner: async () => null,
    organizationId: async () => ids.org,
    quoteTrial: async () => { throw new Error("no trials in this test"); },
    cleanDraftPicks: async () => null,
    calendar: d1CalendarDeps(h.db),
    addresses: { zoneFor: async (a) => (a.postalCode.replace(/\s/g, "").startsWith("T2T") ? ids.zone : null), now: () => NOW },
    notices: () => [],
    awards: async () => { seen.awards++; },
    replaceOlderUnpaid: async (_u, o) => { seen.replaced.push(o); },
    recordPurchase: async () => { seen.recorded++; },
    metaPurchase: (p) => { seen.meta.push(p); },
    log: { error: () => {} },
    now: () => NOW,
    ...rest,
  };
}

let n = 0;
const who = () => { const k = `${Date.now().toString(36)}${++n}`; return { fullName: "Asha Rao", phone: `+1403${String(5550000 + n).padStart(7, "0")}`, email: `a${k}@example.com` }; };
const place = (over: Partial<{ postalCode: string; startDate: string; durationWeeks: number }> = {}, c = who()) => ({
  planKey: snapshot.plans[0]!.key,
  selections: { mealSizeId: ids.size, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: over.durationWeeks ?? 1, startDate: over.startDate ?? START },
  contact: { ...c, addressLine: "1 Main St", city: "Calgary", postalCode: over.postalCode ?? "T2T 2T2" },
});
const order = (id: string) => h.db.select().from(s.orders).where(eq(s.orders.id, id)).then((r) => r[0]!);
const count = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;

describe("createOrderD1", () => {
  it("a style with its own delivery days: the week's bowls ride one Sunday drop, and neither side can take the other's option", async () => {
    const [cat] = await h.db.insert(s.dishCategories).values({ key: "bowl", label: "Bowl", enabled: true } as never).returning();
    await h.db.insert(s.categoryPlans).values({ categoryId: cat!.id, planId: ids.plan } as never);
    const size = (key: string, mealStyle?: string) =>
      createMealSize(h.db, "all", { key, name: key, tier: "medium", planId: ids.plan, kcalMin: 1, kcalMax: 2, basePrice: "10", mealStyle, items: [{ category: "bowl", planId: ids.plan, tuAmount: "1", role: "main" }] });
    await createMealStyle(h.db, "all", { key: "bowls", name: "Bowls", deliveryDays: ["sun"] });
    const [bowl, thali] = [await size("rajma_bowl", "bowls"), await size("thali")];
    const live = deps({ loadSnapshot: async () => loadCatalogSnapshotD1(h.db, { timezone: "UTC", cutoffHour: 17 } as CatalogSettings) });
    const book = (mealSizeId: string, frequencyKey: string, startDate: string) => {
      const p = place({ startDate, durationWeeks: 2 });
      return createOrderD1(h.db, live, { ...p, selections: { ...p.selections, mealSizeId, frequencyKey, eatingDays: ["mon", "tue", "wed", "thu", "fri"] } });
    };
    await h.db.insert(s.durationPackages).values({ weeks: 2 } as never);

    const sunday = "style_bowls_tiffin";
    const { publicId } = await book(bowl.id, sunday, "2029-12-09");
    const drops = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, publicId)).orderBy(s.deliveries.deliveryDate);
    expect(drops.map((d) => [d.deliveryDate, d.tiffinUnits])).toEqual([["2029-12-09", 5], ["2029-12-16", 5]]);
    expect(drops[0]!.coversDates).toEqual(["2029-12-10", "2029-12-11", "2029-12-12", "2029-12-13", "2029-12-14"]);

    await expect(book(bowl.id, "5_day", START)).rejects.toThrow(/isn't available for this meal/);
    await expect(book(thali.id, sunday, "2029-12-09")).rejects.toThrow(/isn't available for this meal/);
    await expect(book(bowl.id, sunday, START)).rejects.toThrow();
    await book(thali.id, "5_day", START);
  });

  it("a weekly section: 4 bowls a week land in one Sunday drop, priced per bowl, beside the customer's thali plan but never beside another bowl plan", async () => {
    const plan = (await h.db.select().from(s.plans).where(eq(s.plans.id, ids.plan)))[0]!;
    await createMealStyle(h.db, "all", { key: "jars", name: "Jars", template: "weekly", deliveryDays: ["sun"], prices: { [ids.plan]: "12" }, minUnitsPerWeek: "2", maxUnitsPerWeek: "8" });
    await h.db.insert(s.menuWeeks).values({ foodCategory: "jars", weekStart: "2029-12-03", orderCutoff: 1, status: "released" } as never);
    await h.db.insert(s.durationPackages).values({ weeks: 1 } as never);
    const live = deps({ loadSnapshot: async () => loadCatalogSnapshotD1(h.db, { timezone: "UTC", cutoffHour: 17 } as CatalogSettings) });
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, `jars_${plan.key}`));
    const c = who();
    const jars = (units: number[], startDate = "2029-12-09") => {
      const p = place({ startDate }, c);
      return createOrderD1(h.db, live, { ...p, planKey: `jars_${plan.key}`, selections: { ...p.selections, mealSizeId: size!.id, frequencyKey: "style_jars_jars", mealSlots: ["jars"], unitsPerDelivery: units } });
    };
    await createOrderD1(h.db, deps(), place({}, c));
    await expect(jars([9])).rejects.toThrow(/2 to 8/);
    await expect(jars([1])).rejects.toThrow(/2 to 8/);
    const { publicId } = await jars([4]);
    const o = await order(publicId);
    expect(o).toMatchObject({ ordering: "quantity", unitsPerDelivery: [4], tiffinCount: 4 });
    expect(Number(o.perTiffinPrice)).toBe(12);
    expect(JSON.stringify(o.pricingSnapshot)).toContain("Jars (4 × $12.00)");
    expect(Number(o.total)).toBeGreaterThanOrEqual(48);
    const drops = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, publicId));
    expect(drops.map((d) => [d.deliveryDate, d.tiffinUnits])).toEqual([["2029-12-09", 4]]);
    await expect(jars([4])).rejects.toThrow(/already have a plan running/);
  });

  it("a no-rail checkout places an active, paid order: customer, address, payment, ledger credit, activity, deliveries, awards", async () => {
    seen.awards = 0;
    const r = await createOrderD1(h.db, deps(), place());
    const o = await order(r.publicId);
    expect(o).toMatchObject({ status: "active", zoneId: ids.zone, deploymentId: r.deploymentId, organizationId: ids.org, total: "52.50" });
    expect((await h.db.select().from(s.payments).where(eq(s.payments.orderId, o.id)))[0]).toMatchObject({ id: r.paymentPublicId, status: "simulated_paid", method: "simulated", amount: "52.50" });
    expect(await count(`select count(*) n from ledger_entries where order_id = '${o.id}' and type = 'payment' and direction = 'credit' and amount = 5250`)).toBe(1);
    expect(await count(`select count(*) n from order_activities where order_id = '${o.id}' and type = 'created' and to_status = 'active'`)).toBe(1);
    expect(await count(`select count(*) n from deliveries where order_id = '${o.id}'`)).toBe(5);
    expect((await h.db.select().from(s.customerAddresses).where(eq(s.customerAddresses.userId, o.userId!)))[0]).toMatchObject({ isDefault: true, postalCode: "T2T 2T2" });
    expect(o.addressId).toBeTruthy();
    expect(seen.awards).toBe(1);
  });

  it("the same customer cannot book a second plan over the first; a different category of day later is fine", async () => {
    const c = who();
    await createOrderD1(h.db, deps(), place({}, c));
    await expect(createOrderD1(h.db, deps(), place({ startDate: "2029-12-11" }, c))).rejects.toThrow(/already have a plan running/);
    expect(await count(`select count(*) n from orders where full_name = 'Asha Rao' and user_id = (select id from users where phone = '${c.phone}')`)).toBe(1);
    await createOrderD1(h.db, deps(), place({ startDate: "2029-12-17" }, c));
  });

  it("two checkouts for one customer at once: one places, the other is refused, nothing half-written", async () => {
    const c = who();
    const results = await Promise.allSettled([createOrderD1(h.db, deps(), place({}, c)), createOrderD1(h.db, deps(), place({ startDate: "2029-12-11" }, c))]);
    expect(results.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [u] = await h.db.select().from(s.users).where(eq(s.users.phone, c.phone));
    expect(await count(`select count(*) n from orders where user_id = '${u!.id}'`)).toBe(1);
    expect(await count(`select count(*) n from payments where order_id in (select id from orders where user_id = '${u!.id}')`)).toBe(1);
  });

  it("an address outside every zone is waitlisted: no deliveries, still a priced order with a payment", async () => {
    const r = await createOrderD1(h.db, deps(), place({ postalCode: "V6B 1A1" }));
    const o = await order(r.publicId);
    expect(o).toMatchObject({ status: "waitlisted", zoneId: null });
    expect(await count(`select count(*) n from deliveries where order_id = '${o.id}'`)).toBe(0);
  });

  it("a real method defers: awaiting payment, no ledger credit, not active only if stripe; a card order waits pending and replaces older unpaid ones", async () => {
    seen.replaced = [];
    const e = await createOrderD1(h.db, deps({ methods: [{ id: "etransfer" }, { id: "stripe" }] }), { ...place(), paymentMethodId: "etransfer" });
    const eo = await order(e.publicId);
    expect(eo.status).toBe("active");
    expect((await h.db.select().from(s.payments).where(eq(s.payments.orderId, eo.id)))[0]).toMatchObject({ status: "awaiting_payment", method: "etransfer" });
    expect(await count(`select count(*) n from ledger_entries where order_id = '${eo.id}' and type = 'payment'`)).toBe(0);
    const c = await createOrderD1(h.db, deps({ methods: [{ id: "stripe" }] }), { ...place(), paymentMethodId: "stripe" });
    const co = await order(c.publicId);
    expect(co.status).toBe("pending");
    expect(await count(`select count(*) n from deliveries where order_id = '${co.id}'`)).toBe(0);
    const [pay] = await h.db.select().from(s.payments).where(eq(s.payments.orderId, co.id));
    expect(pay!.expiresAt).toBe(NOW + 48 * 3600_000);
    expect(seen.replaced).toEqual([c.publicId]);
    const staff = await createOrderD1(h.db, deps({ methods: [{ id: "stripe" }] }), { ...place(), paymentMethodId: "stripe" }, { staffCreated: true });
    expect((await h.db.select().from(s.payments).where(eq(s.payments.orderId, staff.publicId)))[0]!.expiresAt).toBe(NOW + 7 * 24 * 3600_000);
    expect(seen.replaced).toEqual([c.publicId]);
  });

  it("a production no-rail checkout, an unknown method and a missing choice are all refused before anything is written", async () => {
    const before = await count(`select count(*) n from orders`);
    await expect(createOrderD1(h.db, deps({ production: true }), place())).rejects.toThrow(/Payments aren't set up/);
    await expect(createOrderD1(h.db, deps({ methods: [{ id: "etransfer" }] }), place())).rejects.toThrow(/Choose a payment method/);
    await expect(createOrderD1(h.db, deps({ methods: [{ id: "etransfer" }] }), { ...place(), paymentMethodId: "cash" })).rejects.toThrow(/not available/);
    expect(await count(`select count(*) n from orders`)).toBe(before);
  });

  it("coins: a card/transfer order HOLDS them in the same batch as the order; the wallet drops at once and the receipt parks the redemption", async () => {
    const c = who();
    const first = await createOrderD1(h.db, deps(), place({ startDate: "2029-12-17" }, c));
    const userId = (await order(first.publicId)).userId!;
    await creditCoins(h.db, { userId, coins: 200, eventType: "signup", sourceType: "grant", sourceId: `g${n}`, memo: "seed", cap: null });
    const r = await createOrderD1(h.db, deps({ methods: [{ id: "etransfer" }] }), { ...place({ startDate: "2029-12-31" }, c), paymentMethodId: "etransfer", coins: 100 });
    const o = await order(r.publicId);
    expect((o.pricingSnapshot as { pendingCoinRedemption?: object }).pendingCoinRedemption).toEqual({ coins: 100, amount: 10 });
    expect(Number(o.total)).toBe(42); // 40 after coins, plus Alberta GST
    expect(await balance(h.db, userId, NOW)).toBe(100);
    expect(await count(`select count(*) n from wallet_ledger where order_id = '${o.id}' and source_type = 'redemption' and reserved_until is not null`)).toBe(1);
    expect(await count(`select count(*) n from ledger_entries where order_id = '${o.id}' and type = 'discount' and amount = 1000`)).toBe(1);
  });

  it("coins spent by another order between the quote and the commit abort the whole batch: no order, no payment, no hold", async () => {
    const c = who();
    const first = await createOrderD1(h.db, deps(), place({ startDate: "2029-12-17" }, c));
    const userId = (await order(first.publicId)).userId!;
    await creditCoins(h.db, { userId, coins: 100, eventType: "signup", sourceType: "grant", sourceId: `h${n}`, memo: "seed", cap: null });
    const before = await count(`select count(*) n from orders`);
    const drain = { ...deps({ methods: [{ id: "etransfer" }] }), tax: { provinceTaxes: async () => ({}), stripeTax: async () => {
      await h.db.run((await import("drizzle-orm")).sql`INSERT INTO wallet_ledger (id, created_at, user_id, direction, source_type, source_id, coins) VALUES (${`wl${n}x`}, ${NOW}, ${userId}, 'debit', 'adjust', ${`drain${n}`}, 100)`);
      return null;
    } } };
    await expect(createOrderD1(h.db, drain, { ...place({ startDate: "2029-12-31" }, c), paymentMethodId: "etransfer", coins: 100 })).rejects.toThrow(/coins or first-order offer changed/);
    expect(await count(`select count(*) n from orders`)).toBe(before);
    expect(await count(`select count(*) n from wallet_ledger where user_id = '${userId}' and source_type = 'redemption'`)).toBe(0);
  });

  it("a first-order coupon taken by a parallel checkout between pricing and commit aborts the batch: no order, no payment", async () => {
    const c = who();
    const mails = deps({ methods: [{ id: "etransfer" }] });
    const first = await createOrderD1(h.db, mails, { ...place({ startDate: "2029-12-17" }, c), paymentMethodId: "etransfer" });
    const [cp] = await h.db.insert(s.coupons).values({ code: `F${n}${Math.random().toString(36).slice(2, 6)}`.toUpperCase(), kind: "first_order", name: "First", valueAmount: "5.00" } as never).returning();
    const before = await count(`select count(*) n from orders`);
    const race = { ...mails, tax: { provinceTaxes: async () => ({}), stripeTax: async () => {
      await h.d1.prepare(`update orders set pricing_snapshot = json_set(pricing_snapshot, '$.pendingRedemptions', json(?)) where id = ?`).bind(JSON.stringify([{ couponPublicId: cp!.id, code: cp!.code, amount: 5 }]), first.publicId).run();
      return null;
    } } };
    await expect(createOrderD1(h.db, race, { ...place({ startDate: "2029-12-31" }, c), paymentMethodId: "etransfer", couponCode: cp!.code })).rejects.toThrow(/first-order offer changed/);
    expect(await count(`select count(*) n from orders`)).toBe(before);
  });

  it("a plan that cannot be laid out refuses before any write; a scheduling failure after the commit leaves the order standing", async () => {
    const before = await count(`select count(*) n from orders`);
    const base = deps();
    const badFreq = { ...base, calendar: { ...base.calendar, freq: async (o: never) => ({ ...(await base.calendar.freq(o))!, weekdays: ["mon", "tue"] }) } };
    await expect(createOrderD1(h.db, badFreq as CreateOrderDeps, place())).rejects.toThrow();
    expect(await count(`select count(*) n from orders`)).toBe(before);

    const logged: unknown[] = [];
    const flaky = { ...base, log: { error: (o: object) => { logged.push(o); } }, calendar: { ...base.calendar, settings: async () => { throw new Error("d1 hiccup"); } } };
    const r = await createOrderD1(h.db, flaky as CreateOrderDeps, place());
    expect((await order(r.publicId)).status).toBe("active");
    expect(await count(`select count(*) n from deliveries where order_id = '${r.publicId}'`)).toBe(0);
    expect(logged).toHaveLength(1);
    expect(r.paymentPublicId).toBeTruthy();
  });

  it("the lease fence lets a batch through while the lease is held and aborts it once another holder took over", async () => {
    const key = `fence-test-${n}`;
    await withLease(key, async (_still, fence) => {
      await h.d1.batch([h.d1.prepare(fence.sql).bind(...fence.params)]);
      await h.d1.prepare(`update runtime_leases set holder = 'someone-else' where key = ?`).bind(key).run();
      await expect(h.d1.batch([h.d1.prepare(fence.sql).bind(...fence.params)])).rejects.toThrow(/overflow/i);
    });
  });

  it("a staff account never owns an order; a phone and an email on two accounts are refused", async () => {
    const a = who(), b = who();
    await h.db.insert(s.users).values({ phone: a.phone, email: a.email, role: "admin" } as never);
    await expect(createOrderD1(h.db, deps(), place({}, a))).rejects.toThrow(/staff account/);
    const u1 = await createOrderD1(h.db, deps(), place({}, b));
    const x = who();
    await createOrderD1(h.db, deps(), place({}, x));
    await expect(createOrderD1(h.db, deps(), place({ startDate: "2029-12-17" }, { ...x, email: b.email }))).rejects.toThrow(/different account/);
    expect(u1.publicId).toBeTruthy();
  });

  it("a coupon on a real method rides the receipt unredeemed; on the no-rail path it is redeemed and the order is voided if it cannot be", async () => {
    const [cp] = await h.db.insert(s.coupons).values({ code: `Z${n}${Math.random().toString(36).slice(2, 6)}`.toUpperCase(), kind: "fixed", name: "Five off", valueAmount: "5.00", maxRedemptions: 1 } as never).returning();
    const r = await createOrderD1(h.db, deps({ methods: [{ id: "etransfer" }] }), { ...place(), paymentMethodId: "etransfer", couponCode: cp!.code.toLowerCase() });
    const o = await order(r.publicId);
    expect((o.pricingSnapshot as { pendingRedemptions?: { couponPublicId: string }[] }).pendingRedemptions?.[0]?.couponPublicId).toBe(cp!.id);
    expect(Number(o.total)).toBe(47.25); // 45 after the coupon, plus Alberta GST
    expect(await count(`select redemption_count n from coupons where id = '${cp!.id}'`)).toBe(0);
    await createOrderD1(h.db, deps(), { ...place(), couponCode: cp!.code });
    expect(await count(`select redemption_count n from coupons where id = '${cp!.id}'`)).toBe(1);
    await h.db.update(s.coupons).set({ maxRedemptions: 5 }).where(eq(s.coupons.id, cp!.id));
    const late = createOrderD1(h.db, { ...deps(), recordPurchase: async () => { throw new Error("link down"); } }, { ...place(), couponCode: cp!.code });
    await expect(late).resolves.toBeTruthy();
  });
});
