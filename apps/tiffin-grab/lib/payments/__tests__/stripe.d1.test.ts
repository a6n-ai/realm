import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { clearStripeCustomer, clearStripeCustomers, customerStore, payLink, stripeMethodAvailable, stripePayLink, stripeRuntime } from "../stripe.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => {
  bindDbForTests(null);
  await h.close();
});

describe("stripe.d1", () => {
  it("is off until Stripe is configured: no runtime, no card option", async () => {
    expect(await stripeRuntime()).toBeNull();
    expect(await stripeMethodAvailable()).toBe(false);
  });

  it("keeps the Stripe customer id on the user, and clears one or all", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    expect(await customerStore.get(a.user.id)).toBeNull();
    await customerStore.set(a.user.id, "cus_a");
    await customerStore.set(b.user.id, "cus_b");
    expect(await customerStore.get(a.user.id)).toBe("cus_a");
    await clearStripeCustomer(a.user.id);
    expect(await customerStore.get(a.user.id)).toBeNull();
    expect(await customerStore.get(b.user.id)).toBe("cus_b");
    await clearStripeCustomers();
    expect(await customerStore.get(b.user.id)).toBeNull();
  });

  it("links only card payments to the pay page", async () => {
    const { order } = await seedOrder(h.db, "active");
    const [card] = await h.db.insert(s.payments).values({ orderId: order.id, method: "stripe", status: "awaiting_payment", amount: "10.00" } as never).returning();
    const [cash] = await h.db.insert(s.payments).values({ orderId: order.id, method: "cash", status: "pending", amount: "10.00" } as never).returning();
    expect(await stripePayLink(card!.id)).toBe(payLink(card!.id));
    expect(await stripePayLink(cash!.id)).toBeNull();
    expect(await h.db.select().from(s.payments).where(eq(s.payments.id, card!.id))).toHaveLength(1);
  });
});
