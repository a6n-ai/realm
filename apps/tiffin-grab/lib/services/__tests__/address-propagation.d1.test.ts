import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { NOW_2029, seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { createAddressServiceD1 } from "../addresses.d1";
import { createAddressHooksD1 } from "../address-propagation.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let zone: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  const [z] = await h.db.insert(s.deliveryZones).values({ name: "Prop zone", postalPrefixes: ["T2T", "T3T"], active: true } as never).returning();
  zone = z!.id;
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("address-propagation.d1", () => {
  it("detects in-use addresses and propagates address updates to plans", async () => {
    const seeded = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const deps = { zoneFor: async () => zone, now: () => NOW_2029 };
    const book = createAddressServiceD1(h.db, deps);
    const adr = await book.create({ userId: seeded.order.userId!, orgId: null }, { addressLine: "1 Main", city: "Calgary", postalCode: "T2T 2T2" });
    await h.db.update(s.orders).set({ addressId: adr.id }).where(eq(s.orders.id, seeded.order.id));

    const hooks = createAddressHooksD1(h.db, deps);
    expect(await hooks.isInUse(adr.id)).toBe(true);
    expect(await hooks.onUpdated({
      addressId: adr.id,
      after: { fullName: "Asha", addressLine: "99 New Rd", addressUnit: null, city: "Calgary", postalCode: "T3T 3T3", deliveryInstructions: null },
    })).toEqual([]);
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, seeded.order.id));
    expect(o).toMatchObject({ addressLine: "99 New Rd", postalCode: "T3T 3T3" });
  });
});
