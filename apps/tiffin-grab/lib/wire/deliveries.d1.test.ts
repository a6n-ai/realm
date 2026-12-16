import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { applyDeliverySwap, listValidSwapOptionsForDelivery, removeDeliverySwap, rescheduleDelivery, saveMeals, setDeliveryAddress } from "./deliveries.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });

describe("deliveries facade", () => {
  it("refuses a stranger, a customer of another plan and a signed-out caller on every call", async () => {
    const mine = await seedRows(h.db, [{ date: "2030-05-06" }, { date: "2030-05-07" }]);
    const theirs = await seedRows(h.db, [{ date: "2030-05-06" }]);
    const id = mine.rows[0]!.id;
    const calls = [
      () => rescheduleDelivery(id, "2030-05-08"),
      () => setDeliveryAddress(id, { addressId: "x" }, { userId: mine.order.userId! }),
      () => applyDeliverySwap(id, "a", "b", 1),
      () => removeDeliverySwap(id, "swp"),
      () => listValidSwapOptionsForDelivery(id),
      () => saveMeals(id, []),
    ];
    for (const who of [sessionFor(theirs.order.userId!, "user", theirs.org.id), null]) {
      current = who;
      for (const call of calls) await expect(call()).rejects.toThrow();
    }
    const [row] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id));
    expect(row!.deliveryDate).toBe("2030-05-06");
  });

  it("refuses an address book that is not the order owner's, even from the owner", async () => {
    const mine = await seedRows(h.db, [{ date: "2030-06-03" }]);
    current = sessionFor(mine.order.userId!, "user", mine.org.id);
    await expect(setDeliveryAddress(mine.rows[0]!.id, { addressId: "x" }, { userId: "someone-else" })).rejects.toThrow(/not found/i);
  });

  it("lets the plan's customer move their own day", async () => {
    const mine = await seedRows(h.db, [{ date: "2030-07-01" }, { date: "2030-07-02" }]);
    current = sessionFor(mine.order.userId!, "user", mine.org.id);
    const out = await rescheduleDelivery(mine.rows[0]!.id, "2030-07-04");
    expect(out.carriedOn).toBeTruthy();
  });
});
