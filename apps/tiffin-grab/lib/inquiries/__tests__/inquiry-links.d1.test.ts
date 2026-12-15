import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import {
  ensureInquiryForOrder,
  inquiryForOrder,
  inquiryOrderCard,
  linkCustomer,
  logReminderSent,
  mirrorRenewalActivity,
  openRenewal,
  reconcileOrders,
  recordPurchaseD1,
  type LinkEnv,
} from "../inquiry-links.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }, { key: "manual", label: "Manual" }] as never);
});
afterAll(async () => { await h.close(); });

const env: LinkEnv = { now: Date.now(), systemUserId: async () => null };
const buy = (o: { id: string; userId: string | null }, over: object = {}) =>
  recordPurchaseD1(h.db, { orderId: o.id, userId: o.userId!, contact: { fullName: "Asha", email: `a${o.id}@x.com`, phone: `+1${o.id.slice(-8)}` }, kind: "plan", source: "website", ...over } as never, env);
const inquiry = async (id: string) => (await h.db.select().from(s.inquiries).where(eq(s.inquiries.id, id)))[0]!;
const acts = async (id: string) => (await h.db.select({ type: s.inquiryActivities.type }).from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, id))).map((a) => a.type);

describe("recordPurchaseD1", () => {
  it("a first plan order creates the inquiry and converts it; a second call changes nothing", async () => {
    const { order } = await seedOrder(h.db);
    const r = await buy(order);
    expect(r?.round).toBe("first");
    const inq = await inquiry(r!.inquiryId);
    expect(inq).toMatchObject({ stage: "converted", subStatus: "took_plan", customerId: order.userId, currentOrderId: order.id });
    expect((await acts(inq.id)).sort()).toEqual(["converted", "created"]);
    expect(await buy(order)).toEqual(r);
    expect((await acts(inq.id)).length).toBe(2);
  });

  it("a trial converts as took_trial", async () => {
    const { order } = await seedOrder(h.db);
    const r = await buy(order, { kind: "trial" });
    expect((await inquiry(r!.inquiryId)).subStatus).toBe("took_trial");
  });

  it("a later order by the same customer is a renewal round and moves the pointer", async () => {
    const { order, user } = await seedOrder(h.db);
    const first = await buy(order);
    const [second] = (await h.db.insert(s.orders).values({ ...order, id: undefined, deploymentId: `D2-${order.id}`, createdAt: order.createdAt + 5 } as never).returning());
    const r = await buy({ id: second!.id, userId: user.id }, { contact: { fullName: "Asha", email: `a${order.id}@x.com`, phone: `+1${order.id.slice(-8)}` } });
    expect(r).toEqual({ inquiryId: first!.inquiryId, round: "renewal" });
    const inq = await inquiry(first!.inquiryId);
    expect(inq.currentOrderId).toBe(second!.id);
    expect(inq.renewalStatus).toBeNull();
    expect(await acts(inq.id)).toContain("renewed");
  });

  it("an existing open lead with the same phone is converted, not duplicated, and its generated name is replaced", async () => {
    const { order } = await seedOrder(h.db);
    const phone = `+1${order.id.slice(-8)}`;
    const [src] = await h.db.select().from(s.leadSources).where(eq(s.leadSources.key, "website"));
    const [lead] = await h.db.insert(s.inquiries).values({ fullName: "Lead 7", leadNumber: 7, phone, sourceId: src!.id, stage: "contacted" } as never).returning();
    const r = await buy(order);
    expect(r!.inquiryId).toBe(lead!.id);
    const inq = await inquiry(lead!.id);
    expect(inq).toMatchObject({ stage: "converted", fullName: "Asha", customerId: order.userId });
  });

  it("a row held by another customer is left alone and logs a conflict", async () => {
    const a = await seedOrder(h.db);
    const b = await seedOrder(h.db);
    const ra = await buy(a.order);
    const rb = await buy(b.order, { inquiryId: ra!.inquiryId });
    expect(rb).toBeNull();
    expect((await inquiry(ra!.inquiryId)).customerId).toBe(a.user.id);
    expect(await acts(ra!.inquiryId)).toContain("match_conflict");
  });
});

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("inquiry-links.d1 extensions", () => {
  it("linkCustomer links an unlinked inquiry and never overwrites an existing customerId", async () => {
    const a = await seedOrder(h.db);
    const b = await seedOrder(h.db);
    const [src] = await h.db.select().from(s.leadSources).where(eq(s.leadSources.key, "website"));
    const [lead] = await h.db.insert(s.inquiries).values({ fullName: "Link Test", phone: `+1416555${String(seq++).padStart(4, "0")}`, sourceId: src!.id } as never).returning();

    await linkCustomer(h.db, lead!.id, a.user.id, { now: 123_000 });
    expect((await inquiry(lead!.id)).customerId).toBe(a.user.id);

    await linkCustomer(h.db, lead!.id, b.user.id, { now: 124_000 });
    expect((await inquiry(lead!.id)).customerId).toBe(a.user.id);

    await linkCustomer(h.db, "inq_missing", b.user.id, { now: 125_000 });
  });

  it("reconcileOrders links missed orders since sinceMs and repoints or reopens inquiries on cancelled orders", async () => {
    const futureSince = Date.now() + 10_000_000;
    const { order: baseOrder, user } = await seedOrder(h.db, "active");
    // Unlinked order created >= futureSince gets linked; cancelled order is ignored.
    const [missed] = await h.db
      .insert(s.orders)
      .values({ ...baseOrder, id: undefined, deploymentId: `REC1-${tag()}`, createdAt: futureSince + 100 } as never)
      .returning();
    const [cancelledNew] = await h.db
      .insert(s.orders)
      .values({ ...baseOrder, id: undefined, status: "cancelled", deploymentId: `REC2-${tag()}`, createdAt: futureSince + 200 } as never)
      .returning();

    // Separate customer whose only order is cancelled -> inquiry reopens to New when repointed.
    const solo = await seedOrder(h.db, "active");
    const soloRes = await buy(solo.order);
    await h.db.update(s.orders).set({ status: "cancelled" } as never).where(eq(s.orders.id, solo.order.id));

    const res = await reconcileOrders(h.db, futureSince, { ...env, now: futureSince + 500 });
    expect(res.linked).toBeGreaterThanOrEqual(1);
    expect(res.repointed).toBe(1);

    const soloAfter = await inquiry(soloRes!.inquiryId);
    expect(soloAfter).toMatchObject({ currentOrderId: null, subStatus: null, stage: "new" });

    // Customer with an earlier active order and a newer cancelled currentOrderId -> repoints to the earlier active one.
    const [src] = await h.db.select().from(s.leadSources).where(eq(s.leadSources.key, "website"));
    const [repointInq] = await h.db
      .insert(s.inquiries)
      .values({
        fullName: "Repoint User",
        sourceId: src!.id,
        customerId: user.id,
        currentOrderId: cancelledNew!.id,
        stage: "converted",
        subStatus: "took_plan",
      } as never)
      .returning();
    const res2 = await reconcileOrders(h.db, futureSince + 10_000, { ...env, now: futureSince + 600 });
    expect(res2.repointed).toBe(1);
    expect((await inquiry(repointInq!.id)).currentOrderId).toBe(missed!.id);
  });

  it("inquiryForOrder and ensureInquiryForOrder resolve by pointer, customer, contact, or create via recordPurchaseD1", async () => {
    const a = await seedOrder(h.db, "active");
    // Before any inquiry exists, inquiryForOrder returns null; ensureInquiryForOrder creates one from order.fullName when user.name is null.
    expect(await inquiryForOrder(h.db, a.order.id)).toBeNull();
    const created = await ensureInquiryForOrder(h.db, a.order.id, env);
    expect(created).not.toBeNull();
    expect(created!.fullName).toBe(a.order.fullName);
    expect(created!.currentOrderId).toBe(a.order.id);

    // A second order for the same user (without currentOrderId pointing to it yet) still resolves to that customer's inquiry.
    const [second] = await h.db
      .insert(s.orders)
      .values({ ...a.order, id: undefined, deploymentId: `INF-${tag()}`, createdAt: a.order.createdAt + 10 } as never)
      .returning();
    expect((await inquiryForOrder(h.db, second!.id))?.id).toBe(created!.id);

    // Contact-only inquiry belonging to another customer must NOT be returned.
    const c1 = await seedOrder(h.db, "active");
    const c2 = await seedOrder(h.db, "active");
    const sharedPhone = `+1647555${String(1000 + seq++).slice(-4)}`;
    await h.db.update(s.users).set({ phone: sharedPhone } as never).where(eq(s.users.id, c2.user.id));
    await buy(c1.order, { contact: { fullName: "C1", email: `c1_${tag()}@x.com`, phone: sharedPhone } });
    expect(await inquiryForOrder(h.db, c2.order.id)).toBeNull();
  });

  it("openRenewal opens once (auto expected), creates an inquiry if missing, and skips when a later plan exists", async () => {
    const a = await seedOrder(h.db, "active");
    expect(await openRenewal(h.db, a.order.id, { ...env, now: 50_000 })).toBe("opened");
    expect(await openRenewal(h.db, a.order.id, { ...env, now: 51_000 })).toBe("skipped");

    const inq = (await inquiryForOrder(h.db, a.order.id))!;
    expect(inq).toMatchObject({ currentOrderId: a.order.id, renewalStatus: "expected", renewalStatusSource: "auto", renewalStatusSetAt: 50_000 });
    expect((await acts(inq.id)).filter((t) => t === "renewal_started")).toHaveLength(1);

    // When a later plan in the same category already exists, openRenewal skips.
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.deliveries).values({ orderId: b.order.id, organizationId: b.org.id, deliveryDate: "2026-12-25", cutoffAt: 1000, status: "scheduled" } as never);
    const [later] = await h.db
      .insert(s.orders)
      .values({ ...b.order, id: undefined, startDate: "2026-12-28", deploymentId: `OPR-${tag()}`, createdAt: b.order.createdAt + 20 } as never)
      .returning();
    await h.db.insert(s.deliveries).values({ orderId: later!.id, organizationId: b.org.id, deliveryDate: "2027-01-20", cutoffAt: 1000, status: "scheduled" } as never);
    expect(await openRenewal(h.db, b.order.id, env)).toBe("skipped");
  });

  it("logReminderSent dedupes by reminderKey and allows distinct keys", async () => {
    const a = await seedOrder(h.db, "active");
    await ensureInquiryForOrder(h.db, a.order.id, env);
    await logReminderSent(h.db, a.order.id, "renewal:k1", { now: 10_000 });
    await logReminderSent(h.db, a.order.id, "renewal:k1", { now: 11_000 });
    await logReminderSent(h.db, a.order.id, "renewal:k2", { now: 12_000 });
    const inq = (await inquiryForOrder(h.db, a.order.id))!;
    expect((await acts(inq.id)).filter((t) => t === "reminder_sent")).toHaveLength(2);
  });

  it("mirrorRenewalActivity updates inquiry renewal fields only for currentOrderId and always logs activity", async () => {
    const a = await seedOrder(h.db, "active");
    const [staff] = await h.db.insert(s.users).values({ email: `st_${tag()}@x.com`, name: "Rep One", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const inq = (await ensureInquiryForOrder(h.db, a.order.id, env))!;

    await mirrorRenewalActivity(
      h.db,
      a.order.id,
      { type: "status_change", note: "Called", nextFollowUpAt: 99_000, status: { from: null, to: "follow_up", lostReason: null } },
      { now: 60_000, actorId: staff!.id },
    );
    const updated = await inquiry(inq.id);
    expect(updated).toMatchObject({ renewalStatus: "follow_up", renewalStatusSource: "staff", renewalStatusSetAt: 60_000, renewalFollowUpAt: 99_000 });

    // A second order moves currentOrderId away from a.order.id; mirroring on a.order.id logs activity without touching current renewal columns.
    const [second] = await h.db
      .insert(s.orders)
      .values({ ...a.order, id: undefined, deploymentId: `MIR-${tag()}`, createdAt: a.order.createdAt + 10 } as never)
      .returning();
    await buy({ id: second!.id, userId: a.user.id }, { inquiryId: inq.id });
    await mirrorRenewalActivity(
      h.db,
      a.order.id,
      { type: "status_change", note: "Old round note", status: { from: null, to: "not_renewed", lostReason: "price" } },
      { now: 70_000, actorId: staff!.id },
    );
    expect((await inquiry(inq.id)).renewalStatus).toBeNull();
    const allActs = await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, inq.id));
    expect(allActs.some((x) => x.orderId === a.order.id && x.note === "Old round note" && x.createdBy === staff!.id)).toBe(true);
  });

  it("inquiryOrderCard returns summary with roundLabel and org scoping, including activity fallback", async () => {
    const a = await seedOrder(h.db, "active");
    const [staff] = await h.db.insert(s.users).values({ email: `card_${tag()}@x.com`, name: "Card Owner", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const inq = (await ensureInquiryForOrder(h.db, a.order.id, env))!;
    await h.db.update(s.inquiries).set({ organizationId: a.org.id, currentOwner: staff!.id, renewalStatus: "expected", renewalFollowUpAt: 88_000 } as never).where(eq(s.inquiries.id, inq.id));

    expect(await inquiryOrderCard(h.db, a.order.id, [])).toBeNull();
    expect(await inquiryOrderCard(h.db, a.order.id, ["org_other"])).toBeNull();
    expect(await inquiryOrderCard(h.db, a.order.id, [a.org.id])).toEqual({
      publicId: inq.id,
      fullName: a.order.fullName,
      ownerName: "Card Owner",
      stage: "converted",
      renewalStatus: "expected",
      nextFollowUpAt: 88_000,
      roundLabel: "First sale",
    });

    // Second order moves currentOrderId; first order still resolves via activity fallback and second order gets "Renewal 1".
    const [second] = await h.db
      .insert(s.orders)
      .values({ ...a.order, id: undefined, deploymentId: `CRD-${tag()}`, createdAt: a.order.createdAt + 15 } as never)
      .returning();
    await buy({ id: second!.id, userId: a.user.id }, { inquiryId: inq.id });
    expect((await inquiryOrderCard(h.db, a.order.id, "all"))?.roundLabel).toBe("First sale");
    expect((await inquiryOrderCard(h.db, second!.id, "all"))?.roundLabel).toBe("Renewal 1");
  });
});
