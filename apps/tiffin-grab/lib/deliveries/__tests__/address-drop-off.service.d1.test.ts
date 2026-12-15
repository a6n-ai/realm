import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { createAddressServiceD1 } from "@/lib/services/addresses.d1";
import { dropOffsFor, dropOffTexts, resolveDropOff, setAddressDropOff, toDropOffValues } from "../address-drop-off.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

describe("address-drop-off.service.d1", () => {
  it("drops retired tags/strategies in toDropOffValues, dropOffTexts, and dropOffsFor", async () => {
    const [apt, house, retiredTag] = await h.db.insert(s.deliveryStrategyGroups).values([
      { name: "Apartment", active: true },
      { name: "House", active: true },
      { name: "OldPlace", active: false },
    ] as never).returning();

    const [lobby, call, retiredOpt, oldPlaceOpt] = await h.db.insert(s.deliveryStrategies).values([
      { name: "Lobby", groupId: apt!.id, active: true },
      { name: "Call on arrival", groupId: apt!.id, active: true },
      { name: "Retired", groupId: apt!.id, active: false },
      { name: "Old", groupId: retiredTag!.id, active: true },
    ] as never).returning();

    expect(await toDropOffValues(h.db, [
      { tagId: apt!.id, strategyIds: [lobby!.id, retiredOpt!.id, call!.id] },
      { tagId: retiredTag!.id, strategyIds: [oldPlaceOpt!.id] },
      { tagId: null, strategyIds: [] },
    ])).toEqual([
      { tagId: apt!.id, strategyIds: [lobby!.id, call!.id] },
      { tagId: null, strategyIds: [] },
      { tagId: null, strategyIds: [] },
    ]);

    expect(await dropOffTexts(h.db, [
      { tagId: apt!.id, strategyIds: [lobby!.id, retiredOpt!.id, call!.id] },
      { tagId: house!.id, strategyIds: [] },
      { tagId: retiredTag!.id, strategyIds: [oldPlaceOpt!.id] },
      { tagId: null, strategyIds: [] },
    ])).toEqual([
      "Apartment: Lobby, Call on arrival",
      "House",
      null,
      null,
    ]);

    const { user } = await seedOrder(h.db, "active");
    const book = createAddressServiceD1(h.db, { zoneFor: async () => null });
    const a1 = await book.create({ userId: user.id, orgId: null }, { addressLine: "1 Main St", city: "Calgary", postalCode: "T2T 2T2" });
    const a2 = await book.create({ userId: user.id, orgId: null }, { addressLine: "2 Elm Ave", city: "Calgary", postalCode: "T3T 3T3" });
    const a3 = await book.create({ userId: user.id, orgId: null }, { addressLine: "3 Oak Rd", city: "Calgary", postalCode: "T4T 4T4" });

    const resolved = await resolveDropOff(h.db, { tagId: apt!.id, strategyIds: [lobby!.id] });
    expect(resolved).toEqual({ tagId: apt!.id, strategyIds: [lobby!.id] });
    await setAddressDropOff(h.db, user.id, a1.id, { tagId: apt!.id, strategyIds: [lobby!.id] });
    await h.db.update(s.customerAddresses).set({ deliveryTagId: retiredTag!.id, deliveryStrategyIds: [oldPlaceOpt!.id] }).where(eq(s.customerAddresses.id, a2.id));

    expect(await dropOffsFor(h.db, [])).toEqual({});
    expect(await dropOffsFor(h.db, [a1.id, a2.id, a3.id])).toEqual({
      [a1.id]: { tagId: apt!.id, strategyIds: [lobby!.id] },
    });
  });
});
