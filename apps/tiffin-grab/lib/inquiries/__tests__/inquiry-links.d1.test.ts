import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { recordPurchaseD1, type LinkEnv } from "../inquiry-links.d1";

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
