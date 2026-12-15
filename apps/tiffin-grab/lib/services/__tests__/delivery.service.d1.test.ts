import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { createDeliveryServiceD1, isAddressTagInUse, isStrategyInUse, isTagInUse } from "../delivery.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("delivery.service.d1", () => {
  it("reads/updates base charge and store origin with null-org fallback", async () => {
    const { org } = await seedOrder(h.db, "active");
    const svc = createDeliveryServiceD1(h.db);
    expect(await svc.getBaseDeliveryCharge(org.id)).toBe(0);
    await svc.updateBaseDeliveryCharge(4.5, null);
    expect(await svc.getBaseDeliveryCharge(null)).toBe(4.5);
    await svc.saveStoreOrigin(51.05, -114.07, null);
    expect(await svc.getStoreOrigin(org.id)).toEqual({ lat: 51.05, lng: -114.07 });
    await svc.saveStoreOrigin(43.65, -79.38, org.id);
    expect(await svc.getStoreOrigin(org.id)).toEqual({ lat: 43.65, lng: -79.38 });
  });

  it("checks strategy, group tag, and address tag usage across orders and json_each arrays", async () => {
    const { order } = await seedOrder(h.db, "active");
    const [grp] = await h.db.insert(s.deliveryStrategyGroups).values({ name: `Apt-${order.id}` } as never).returning();
    const [strat] = await h.db.insert(s.deliveryStrategies).values({ name: `Lobby-${order.id}`, groupId: grp!.id } as never).returning();
    const [atag] = await h.db.insert(s.addressTags).values({ name: `School-${order.id}` } as never).returning();

    expect(await isStrategyInUse(h.db, strat!.id)).toBe(false);
    expect(await isTagInUse(h.db, grp!.id)).toBe(false);
    expect(await isAddressTagInUse(h.db, atag!.id)).toBe(false);

    await h.db.insert(s.orders).values({
      ...order,
      id: `ord_ref_${order.id}`,
      deploymentId: `DEP_${order.id}`,
      deliveryStrategyIds: [strat!.id],
      deliveryTagId: grp!.id,
      addressTagId: atag!.id,
    } as never);

    expect(await isStrategyInUse(h.db, strat!.id)).toBe(true);
    expect(await isTagInUse(h.db, grp!.id)).toBe(true);
    expect(await isAddressTagInUse(h.db, atag!.id)).toBe(true);

    const svc = createDeliveryServiceD1(h.db);
    expect(await svc.deleteDeliveryStrategy(strat!.id, null)).toEqual({ retired: true });
    expect(await svc.deleteDeliveryStrategyGroup(grp!.id, null)).toEqual({ retired: true });
    expect(await svc.deleteAddressTag(atag!.id, null)).toEqual({ retired: true });
  });

  it("manages zone types and connects strategies atomically", async () => {
    const svc = createDeliveryServiceD1(h.db);
    const [z] = await h.db.insert(s.deliveryZones).values({ name: "Zone A", postalPrefixes: ["T2T"] } as never).returning();
    const [t] = await h.db.insert(s.deliveryTypes).values({ key: `std_${z!.id}`, label: "Standard" } as never).returning();
    await svc.setZoneTypes(z!.id, [t!.id], null);
    const zones = await svc.listZones({ includeInactive: true, orgId: null });
    expect(zones.find((x) => x.publicId === z!.id)!.types.map((x) => x.publicId)).toEqual([t!.id]);
    await svc.retireZone(z!.id, null);
    expect((await svc.listZones({ includeInactive: false, orgId: null })).some((x) => x.publicId === z!.id)).toBe(false);
  });
});
