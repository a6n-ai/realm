import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { ValidationError, nextWeekday } from "@foundry/commons";
import { db } from "@/db/client";
import { deleteNonSystemUsers } from "@/db/test-helpers";
import { deliveries, deliveryFrequencies, ledgerEntries, mealSizeItems, mealSizes, orderActivities, orders, payments, plans, users } from "@/db/schema";
import { invalidateCatalogSnapshot, loadCatalogSnapshot } from "@/lib/catalog/load";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const paymentReads = vi.fn();
vi.mock("@/lib/payments/order-payments", async (orig) => {
  const real = await orig<typeof import("@/lib/payments/order-payments")>();
  return { ...real, orderPaymentStatuses: (...a: Parameters<typeof real.orderPaymentStatuses>) => (paymentReads(), real.orderPaymentStatuses(...a)) };
});
const { createOrder } = await import("../create-order");
const { listOrdersPage } = await import("../orders.service");
const { getLookOutStats } = await import("../orders-stats.service");

async function reset() {
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

const baseInput = (mealSizePublicId: string, planKey: string) => ({
  planKey,
  selections: {
    mealSizeId: mealSizePublicId,
    frequencyKey: "5_day" as const,
    persons: 1,
    mealSlots: ["lunch"],
    includeSaturday: false,
    includeSunday: false,
    durationWeeks: 1,
    startDate: nextWeekday(new Date()).toISOString().slice(0, 10),
  },
  contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`,  fullName: "A B", phone: "+16475550111", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
});

describe("createOrder (integration)", () => {
  beforeEach(reset);
  afterAll(reset);

  it("provisions a customer by phone, prices server-side, writes order + payment", async () => {
    const snap = await loadCatalogSnapshot();
    const { deploymentId, publicId } = await createOrder(baseInput(snap.mealSizes[0].publicId, snap.plans[0].key));
    expect(deploymentId).toMatch(/^SUB-/);
    expect(publicId).toMatch(/^ord_/);
    const [u] = await db.select().from(users).where(eq(users.phone, "+16475550111"));
    expect(u.role).toBe("user");
    const [o] = await db.select().from(orders).where(eq(orders.deploymentId, deploymentId));
    expect(o.publicId).toBe(publicId);
    expect(Number(o.total)).toBeGreaterThan(0);
    expect(o.tiffinCount).toBeGreaterThan(0);
    expect(Number.isInteger(o.tiffinCount)).toBe(true);
    expect(Number(o.perTiffinPrice)).toBeGreaterThan(0);
    // total = tiffins priced out, plus sales tax for the delivery province.
    const taxTotal = (o.pricingSnapshot as { taxTotal: number }).taxTotal;
    expect(Number(o.total)).toBeCloseTo(Number(o.perTiffinPrice) * o.tiffinCount + taxTotal, 2);
    const pays = await db.select().from(payments).where(eq(payments.orderId, o.id));
    expect(pays).toHaveLength(1);
    // A zone-matched order lands on "active" directly (createOrder never calls
    // activate()) and must materialize its N delivery rows in the same tx.
    expect(o.status).toBe("active");
    const drops = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id));
    expect(drops.length).toBe(o.durationWeeks * 5); // 5_day frequency
    expect(drops.every((d) => d.status === "scheduled" && d.makeupForDeliveryId === null)).toBe(true);
  });

  it("seeds the activity timeline with a created row matching the initial status", async () => {
    const snap = await loadCatalogSnapshot();
    const { deploymentId } = await createOrder(baseInput(snap.mealSizes[0].publicId, snap.plans[0].key));
    const [o] = await db.select().from(orders).where(eq(orders.deploymentId, deploymentId));
    const acts = await db.select().from(orderActivities).where(eq(orderActivities.orderId, o.id));
    expect(acts).toHaveLength(1);
    expect(acts[0].type).toBe("created");
    expect(acts[0].toStatus).toBe(o.status);
  });

  it("reuses an existing customer on a second order with the same phone", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    await createOrder(input);
    // Second order for the same phone needs a non-overlapping window — the
    // guard under test here is customer dedup by phone, not the overlap rule.
    const secondStart = nextWeekday(new Date());
    secondStart.setUTCDate(secondStart.getUTCDate() + input.selections.durationWeeks * 7);
    await createOrder({
      ...input,
      selections: { ...input.selections, startDate: secondStart.toISOString().slice(0, 10) },
    });
    const rows = await db.select().from(users).where(eq(users.phone, "+16475550111"));
    expect(rows).toHaveLength(1);
  });

  // A returning customer who checks out logged-out and types a different number
  // must still be recognised, or the overlap guard runs against a brand-new
  // account and happily double-books the same calendar days.
  it("recognises a logged-out returning customer by email when the phone differs", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    await createOrder(input);

    // Same person, same email, second phone number, overlapping window.
    await expect(
      createOrder({
        ...input,
        contact: { ...input.contact, phone: "+16475550999" },
      }),
    ).rejects.toThrow(/already have a plan running/);

    // And no second account was minted for the new number.
    const rows = await db.select().from(users).where(eq(users.email, input.contact.email));
    expect(rows).toHaveLength(1);
  });

  it("attaches a non-overlapping order to the matched account rather than a new one", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    await createOrder(input);

    const laterStart = nextWeekday(new Date());
    laterStart.setUTCDate(laterStart.getUTCDate() + input.selections.durationWeeks * 7);
    const { deploymentId } = await createOrder({
      ...input,
      contact: { ...input.contact, phone: "+16475550999" },
      selections: { ...input.selections, startDate: laterStart.toISOString().slice(0, 10) },
    });

    const [matched] = await db.select().from(users).where(eq(users.email, input.contact.email));
    const [o] = await db.select().from(orders).where(eq(orders.deploymentId, deploymentId));
    expect(o.userId).toBe(matched.id);
  });

  // The phone and the email are two different people's accounts: picking either
  // one would put this order, and the overlap guard's verdict, on a stranger.
  it("refuses an order whose phone and email belong to two different accounts", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    await db.insert(users).values([
      { email: "phone-holder@x.com", phone: input.contact.phone, role: "user" },
      { email: input.contact.email, role: "user" },
    ]);

    await expect(createOrder(input)).rejects.toThrow(/phone number is saved on a different account/);
    expect(await db.select().from(orders)).toHaveLength(0);
  });

  it("attaches to ownerUserId without provisioning by phone", async () => {
    const snap = await loadCatalogSnapshot();
    const [owner] = await db.insert(users).values({ email: "owner@x.com", role: "user" }).returning();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const { deploymentId } = await createOrder(input, { ownerUserId: owner.publicId });
    const [o] = await db.select().from(orders).where(eq(orders.deploymentId, deploymentId));
    expect(o.userId).toBe(owner.id);
    // No customer provisioned for the typed phone.
    const phoned = await db.select().from(users).where(eq(users.phone, "+16475550111"));
    expect(phoned).toHaveLength(0);
  });

  it("allows a second live plan when ownerUserId is set (customer checkout)", async () => {
    const snap = await loadCatalogSnapshot();
    const [owner] = await db.insert(users).values({ email: "two-plan@x.com", role: "user" }).returning();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    await createOrder(input, { ownerUserId: owner.publicId });
    // Second plan needs a non-overlapping window — this test's subject is that a
    // customer CAN carry two concurrent plans at all, not that windows may overlap.
    const secondStart = nextWeekday(new Date());
    secondStart.setUTCDate(secondStart.getUTCDate() + input.selections.durationWeeks * 7);
    const secondInput = { ...input, selections: { ...input.selections, startDate: secondStart.toISOString().slice(0, 10) } };
    await expect(createOrder(secondInput, { ownerUserId: owner.publicId })).resolves.toMatchObject({
      publicId: expect.stringMatching(/^ord_/),
    });
    const rows = await db.select().from(orders).where(eq(orders.userId, owner.id));
    expect(rows).toHaveLength(2);
  });

  it("rejects a malformed phone", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    input.contact.phone = "12";
    await expect(createOrder(input)).rejects.toBeInstanceOf(ValidationError);
  });

  it("stores order phone as E.164 on the user row", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    input.contact.phone = "647 555 0100";
    await createOrder(input);
    const [u] = await db.select().from(users).where(eq(users.phone, "+16475550100"));
    expect(u).toBeDefined();
    expect(u.phone).toBe("+16475550100");
  });

  it("stores and round-trips lat/lng when the contact carries them", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    (input.contact as { lat?: number; lng?: number }).lat = 43.65107;
    (input.contact as { lat?: number; lng?: number }).lng = -79.347015;
    const { deploymentId } = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.deploymentId, deploymentId));
    expect(o.latitude).toBeCloseTo(43.65107, 6);
    expect(o.longitude).toBeCloseTo(-79.347015, 6);
  });

  it("stores null lat/lng when the contact omits them", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const { deploymentId } = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.deploymentId, deploymentId));
    expect(o.latitude).toBeNull();
    expect(o.longitude).toBeNull();
  });
});

describe("plan overlap guard: only running plans reserve days", () => {
  beforeEach(reset);
  afterAll(reset);

  it("a cancelled plan does not block a new plan on the same days", async () => {
    const { earliestNewPlanStart } = await import("../order-window");
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const first = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.publicId, first.publicId));
    expect(await earliestNewPlanStart(db, o.userId!, "tiffin")).not.toBeNull();

    await db.update(orders).set({ status: "cancelled" }).where(eq(orders.id, o.id));
    await db.update(deliveries).set({ status: "cancelled" }).where(eq(deliveries.orderId, o.id));

    expect(await earliestNewPlanStart(db, o.userId!, "tiffin")).toBeNull();
    await expect(createOrder(input)).resolves.toBeTruthy();
  });

  it("cancelled delivery rows of a running plan do not stretch its reserved window", async () => {
    const { earliestNewPlanStart } = await import("../order-window");
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const first = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.publicId, first.publicId));
    const before = await earliestNewPlanStart(db, o.userId!, "tiffin");

    const [last] = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id)).orderBy(desc(deliveries.deliveryDate)).limit(1);
    await db.insert(deliveries).values({ ...last, id: undefined, publicId: undefined, deliveryDate: "2099-01-05", status: "cancelled" });

    expect(await earliestNewPlanStart(db, o.userId!, "tiffin")).toBe(before);
  });

  it("a skipped last day made up earlier does not hold its date", async () => {
    const { earliestNewPlanStart, lastRunningTiffinDate } = await import("../order-window");
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const first = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.publicId, first.publicId));
    const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id)).orderBy(asc(deliveries.deliveryDate));
    const [last, prev] = [rows.at(-1)!, rows.at(-2)!];
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, last.id));
    await db.update(deliveries).set({ makeupForDeliveryId: last.id }).where(eq(deliveries.id, prev.id));

    const next = new Date(`${prev.deliveryDate}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    expect(await earliestNewPlanStart(db, o.userId!, "tiffin")).toBe(next.toISOString().slice(0, 10));
    expect(await lastRunningTiffinDate(db, o.userId!, "tiffin")).toBe(prev.deliveryDate);
  });

  it("a plan trimmed short frees its weeks: the next plan may start the day after its last tiffin", async () => {
    const { earliestNewPlanStart } = await import("../order-window");
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const first = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.publicId, first.publicId));
    const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id)).orderBy(asc(deliveries.deliveryDate));
    await db.update(deliveries).set({ status: "cancelled" }).where(inArray(deliveries.id, rows.slice(1).map((r) => r.id)));

    const next = new Date(`${rows[0].deliveryDate}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    expect(await earliestNewPlanStart(db, o.userId!, "tiffin")).toBe(next.toISOString().slice(0, 10));
  });
});

describe("runningPlans: what the staff order form lists", () => {
  beforeEach(reset);
  afterAll(reset);

  it("lists the running plan with the last day it holds, and nothing once it is cancelled", async () => {
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const { publicId } = await createOrder(input);
    const { earliestNewPlanStart, runningPlans } = await import("../order-window");
    const [user] = await db.select().from(users).where(eq(users.email, input.contact.email));

    const [plan, ...rest] = await runningPlans(db, user.id, "tiffin");
    expect(rest).toHaveLength(0);
    expect(plan).toMatchObject({ publicId, status: "active", startDate: input.selections.startDate, mealSize: snap.mealSizes[0].name });
    // The day after the listed last day is the first day a new plan may start.
    const next = new Date(`${plan.lastDay}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    expect(next.toISOString().slice(0, 10)).toBe(await earliestNewPlanStart(db, user.id, "tiffin"));
    // The last delivery is the real last tiffin day, never past the band the plan holds.
    const [{ last }] = await db.select({ last: sql<string>`max(${deliveries.deliveryDate})` }).from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId)).where(eq(orders.publicId, publicId));
    expect(plan.lastDelivery).toBe(last);
    expect(plan.lastDelivery! <= plan.lastDay).toBe(true);

    await db.update(orders).set({ status: "cancelled" }).where(eq(orders.publicId, publicId));
    expect(await runningPlans(db, user.id, "tiffin")).toHaveLength(0);
  });
});

describe("plan overlap guard: per food category", () => {
  async function dropJain() {
    await db.delete(mealSizes).where(eq(mealSizes.key, "jain-s4-test-size"));
    await db.delete(plans).where(eq(plans.key, "jain-s4-test"));
    await db.delete(deliveryFrequencies).where(eq(deliveryFrequencies.key, "jain_5_day_s4"));
    // Otherwise the next test reads a cached catalog that still lists the Jain rows just deleted.
    await invalidateCatalogSnapshot();
  }
  beforeEach(async () => {
    await reset();
    await dropJain();
  });
  afterAll(async () => {
    await reset();
    await dropJain();
  });

  async function jainInput() {
    const snap = await loadCatalogSnapshot();
    const [base] = await db.select().from(plans).where(eq(plans.key, snap.plans[0].key));
    const [freq] = await db.select().from(deliveryFrequencies).where(eq(deliveryFrequencies.key, "5_day"));
    const [jainPlan] = await db.insert(plans).values({ ...base, id: undefined, publicId: undefined, key: "jain-s4-test", foodCategory: "jain" } as typeof plans.$inferInsert).returning();
    const [size] = await db.select().from(mealSizes).where(eq(mealSizes.publicId, snap.mealSizes[0].publicId));
    const [jainSize] = await db.insert(mealSizes).values({ ...size, id: undefined, publicId: undefined, key: "jain-s4-test-size", planId: jainPlan.id } as typeof mealSizes.$inferInsert).returning();
    const items = await db.select().from(mealSizeItems).where(eq(mealSizeItems.mealSizeId, size.id));
    await db.insert(mealSizeItems).values(items.map((i) => ({ ...i, id: undefined, publicId: undefined, mealSizeId: jainSize.id, planId: jainPlan.id }) as typeof mealSizeItems.$inferInsert));
    await db.insert(deliveryFrequencies).values({ ...freq, id: undefined, publicId: undefined, key: "jain_5_day_s4", foodCategory: "jain" } as typeof deliveryFrequencies.$inferInsert);
    await invalidateCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    return { input, jain: { ...input, planKey: "jain-s4-test", selections: { ...input.selections, mealSizeId: jainSize.publicId, frequencyKey: "jain_5_day_s4" as never } } };
  }

  it("accepts a Jain plan overlapping an Indian plan of the same customer (same template, other category)", async () => {
    const { input, jain } = await jainInput();
    await createOrder(input);
    await expect(createOrder(jain)).resolves.toMatchObject({ publicId: expect.stringMatching(/^ord_/) });
    const [u] = await db.select().from(users).where(eq(users.email, input.contact.email));
    expect(await db.select().from(orders).where(eq(orders.userId, u.id))).toHaveLength(2);
  });

  it("rejects two plans of the same category overlapping", async () => {
    const { input, jain } = await jainInput();
    await createOrder(jain);
    await expect(createOrder({ ...jain, contact: { ...jain.contact, phone: "+16475550999" } })).rejects.toThrow(/already have a plan running/);
    await expect(createOrder(jain)).rejects.toBeInstanceOf(ValidationError);
    void input;
  });

  it("assertStartable and earliestNewPlanStart only see the plan's own category", async () => {
    const { earliestNewPlanStart, assertStartable } = await import("../order-window");
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    const first = await createOrder(input);
    const [o] = await db.select().from(orders).where(eq(orders.publicId, first.publicId));
    const args = { userId: o.userId!, organizationId: null, startDate: input.selections.startDate, durationWeeks: 1 };
    await expect(assertStartable(db, { ...args, foodCategory: "jain" })).resolves.toBeUndefined();
    await expect(assertStartable(db, { ...args, foodCategory: "healthy" })).resolves.toBeUndefined();
    await expect(assertStartable(db, { ...args, foodCategory: "tiffin" })).rejects.toBeInstanceOf(ValidationError);
    expect(await earliestNewPlanStart(db, o.userId!, "jain")).toBeNull();
    expect(await earliestNewPlanStart(db, o.userId!, "tiffin")).not.toBeNull();
  });
});

describe("activate: a waitlisted plan meets the overlap guard", () => {
  beforeEach(reset);
  afterAll(reset);

  it("refuses to activate onto days a running plan already holds", async () => {
    const { ordersService } = await import("../orders.service");
    const snap = await loadCatalogSnapshot();
    const input = baseInput(snap.mealSizes[0].publicId, snap.plans[0].key);
    await createOrder(input);
    const laterStart = nextWeekday(new Date());
    laterStart.setUTCDate(laterStart.getUTCDate() + 7);
    const second = await createOrder({ ...input, selections: { ...input.selections, startDate: laterStart.toISOString().slice(0, 10) } });
    const [o2] = await db.select().from(orders).where(eq(orders.publicId, second.publicId));
    // Waitlisted with the running plan's start: overlaps, and holds no days yet.
    await db.delete(deliveries).where(eq(deliveries.orderId, o2.id));
    await db.update(orders).set({ status: "waitlisted", startDate: input.selections.startDate }).where(eq(orders.id, o2.id));

    await expect(ordersService.activate(second.publicId)).rejects.toThrow(/already have a plan running/);
    const [after] = await db.select().from(orders).where(eq(orders.id, o2.id));
    expect(after.status).toBe("waitlisted");
  });
});

describe("orders list without finance:read", () => {
  beforeEach(reset);
  afterAll(reset);

  it("reads no payment for the rows or the flagged unpaid count", async () => {
    const snap = await loadCatalogSnapshot();
    const { publicId } = await createOrder(baseInput(snap.mealSizes[0].publicId, snap.plans[0].key));
    const [row] = await db.update(orders).set({ lookOutAt: Date.now() }).where(eq(orders.publicId, publicId)).returning();
    await db.insert(payments).values({ orderId: row!.id, amount: "10.00", status: "pending_verification" });
    const range = { from: 0, to: Date.now() + 1000 };

    expect((await getLookOutStats("all", range)).unpaid).toBe(1);
    expect(await getLookOutStats("all", range, { hidePayments: true })).toMatchObject({ flagged: 1, unpaid: 0 });

    const page = { page: 0, size: 5 };
    expect((await listOrdersPage(undefined, page, undefined, "all")).items[0]!.paymentStatus).not.toBeNull();
    paymentReads.mockClear();
    expect((await listOrdersPage(undefined, page, undefined, "all", { hidePayments: true })).items[0]!.paymentStatus).toBeNull();
    expect(paymentReads).not.toHaveBeenCalled();
  });
});
