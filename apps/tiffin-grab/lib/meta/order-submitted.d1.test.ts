import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { sendMetaOrderSubmittedD1 } from "./order-submitted.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const pay = async (orderId: string, orgId: string, status: string) =>
  (await h.db.insert(s.payments).values({ orderId, organizationId: orgId, status, method: "etransfer", amount: "50.00", surchargeAmount: "2.00", claimedAt: 1_800_000_000_000 } as never).returning())[0]!;

describe("order_submitted on D1", () => {
  it("sends once the claim is pending verification, with the paid total and the funnel event id", async () => {
    const sent: Record<string, any>[] = [];
    const deps = { send: async (a: Record<string, unknown>) => { sent.push(a); }, currency: async () => "CAD" };
    const a = await seedOrder(h.db, "pending");
    await sendMetaOrderSubmittedD1(h.db, (await pay(a.order.id, a.org.id, "awaiting_payment")).id, deps);
    const p = await pay(a.order.id, a.org.id, "pending_verification");
    await sendMetaOrderSubmittedD1(h.db, p.id, deps);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ eventName: "order_submitted", eventId: `order_submitted:${p.id}`, eventTime: 1_800_000_000, customData: { value: 52, currency: "CAD", order_id: a.order.id } });

    const c = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ metaAttribution: { consent: false } as never }).where(eq(s.orders.id, c.order.id));
    await sendMetaOrderSubmittedD1(h.db, (await pay(c.order.id, c.org.id, "pending_verification")).id, deps);
    expect(sent).toHaveLength(1);
  });

  it("never throws when the send fails", async () => {
    const a = await seedOrder(h.db, "pending");
    const p = await pay(a.order.id, a.org.id, "pending_verification");
    await expect(sendMetaOrderSubmittedD1(h.db, p.id, { send: async () => { throw new Error("graph down"); }, currency: async () => "CAD" })).resolves.toBeUndefined();
  });
});
