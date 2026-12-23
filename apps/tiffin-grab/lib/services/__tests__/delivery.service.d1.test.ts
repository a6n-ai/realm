import { eq } from "drizzle-orm";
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

  it("connects strategies of one client and group, and refuses ids of another client or group", async () => {
    const [orgA, orgB] = await h.db.insert(s.organization).values([{ name: "DA", clientCode: "DA" }, { name: "DB", clientCode: "DB" }] as never).returning();
    const [gA, gA2, gB] = await h.db.insert(s.deliveryStrategyGroups).values([
      { name: "GA", organizationId: orgA!.id }, { name: "GA2", organizationId: orgA!.id }, { name: "GB", organizationId: orgB!.id },
    ] as never).returning();
    const [a1, a2, other, b1] = await h.db.insert(s.deliveryStrategies).values([
      { name: "a1", groupId: gA!.id, organizationId: orgA!.id },
      { name: "a2", groupId: gA!.id, organizationId: orgA!.id },
      { name: "a-other-group", groupId: gA2!.id, organizationId: orgA!.id },
      { name: "b1", groupId: gB!.id, organizationId: orgB!.id },
    ] as never).returning();
    const svc = createDeliveryServiceD1(h.db);
    await expect(svc.connectDeliveryStrategy(a1!.id, [b1!.id], orgA!.id)).rejects.toThrow(/not found/i);
    await expect(svc.connectDeliveryStrategy(a1!.id, [other!.id], orgA!.id)).rejects.toThrow(/not found/i);
    const [stillB] = await h.db.select().from(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, b1!.id));
    expect(stillB!.connectionId).toBeNull();
    const connId = await svc.connectDeliveryStrategy(a1!.id, [a2!.id], orgA!.id);
    expect(connId).toBeTruthy();
    const rows = await h.db.select().from(s.deliveryStrategies).where(eq(s.deliveryStrategies.connectionId, connId!));
    expect(rows.map((r) => r.id).sort()).toEqual([a1!.id, a2!.id].sort());
  });

  it("deleting the strategies of a connected set lets its tag be deleted", async () => {
    const svc = createDeliveryServiceD1(h.db);
    const [grp] = await h.db.insert(s.deliveryStrategyGroups).values({ name: "Prune tag" } as never).returning();
    const [a, b] = await h.db.insert(s.deliveryStrategies).values([
      { name: "prune a", groupId: grp!.id },
      { name: "prune b", groupId: grp!.id },
    ] as never).returning();
    await svc.connectDeliveryStrategy(a!.id, [b!.id], null);
    expect(await svc.deleteDeliveryStrategy(a!.id, null)).toEqual({ retired: false });
    const [left] = await h.db.select().from(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, b!.id));
    expect(left!.connectionId).toBeNull();
    expect(await svc.deleteDeliveryStrategy(b!.id, null)).toEqual({ retired: false });
    expect(await svc.deleteDeliveryStrategyGroup(grp!.id, null)).toEqual({ retired: false });
  });

  it("saveZone creates, updates with zone-type links without re-geocoding, and rejects cross-client id", async () => {
    const [orgA, orgB] = await h.db.insert(s.organization).values([
      { name: "ZA", clientCode: "ZA_SAVE" },
      { name: "ZB", clientCode: "ZB_SAVE" },
    ] as never).returning();
    let geocodeCalls = 0;
    const audits: { entity: string; entityPublicId: string; operation: string }[] = [];
    const svc = createDeliveryServiceD1(h.db, {
      actorId: "usr_actor",
      now: () => 1_700_000_000_000,
      geocodeZone: async () => {
        geocodeCalls += 1;
        return { lat: 43.651234, lng: -79.381234 };
      },
      audit: async (e) => { audits.push(e); },
    });

    const created = await svc.saveZone(
      { name: "  Downtown  ", postalPrefixes: ["m5v 2t6", "M5V2T6"], slotWindow: "5-7pm", active: true },
      orgA!.id,
    );
    expect(created).toMatchObject({
      publicId: created.id,
      name: "Downtown",
      radiusKm: null,
      postalPrefixes: ["M5V2T6"],
      slotWindow: "5-7pm",
      active: true,
      lat: 43.651234,
      lng: -79.381234,
      types: [],
    });
    expect(geocodeCalls).toBe(1);
    expect(audits[0]).toMatchObject({ entity: "delivery_zones", entityPublicId: created.id, operation: "create" });

    const [t] = await h.db.insert(s.deliveryTypes).values({
      key: `zone_type_${created.id}`,
      label: "Evening",
      organizationId: orgA!.id,
    } as never).returning();
    await svc.setZoneTypes(created.publicId, [t!.id], orgA!.id);

    const updated = await svc.saveZone(
      { publicId: created.publicId, name: "Downtown Core", radiusKm: 10, active: true },
      orgA!.id,
    );
    expect(updated).toMatchObject({
      id: created.id,
      publicId: created.id,
      name: "Downtown Core",
      radiusKm: 10,
      postalPrefixes: [],
      lat: 43.651234,
      lng: -79.381234,
    });
    expect(updated.types.map((x) => x.publicId)).toEqual([t!.id]);
    expect(geocodeCalls).toBe(1);

    const [bZone] = await h.db.insert(s.deliveryZones).values({
      name: "B Zone",
      postalPrefixes: ["T2T"],
      organizationId: orgB!.id,
    } as never).returning();
    await expect(
      svc.saveZone({ publicId: bZone!.id, name: "Hijack", postalPrefixes: ["T2T"], active: true }, orgA!.id),
    ).rejects.toThrow(/not found/i);
    const [unchanged] = await h.db.select().from(s.deliveryZones).where(eq(s.deliveryZones.id, bZone!.id));
    expect(unchanged!.name).toBe("B Zone");
  });

  it("saveType creates, updates keeping key immutable, and rejects cross-client id", async () => {
    const [orgA, orgB] = await h.db.insert(s.organization).values([
      { name: "TA", clientCode: "TA_SAVE" },
      { name: "TB", clientCode: "TB_SAVE" },
    ] as never).returning();
    const svc = createDeliveryServiceD1(h.db, { actorId: "usr_actor", now: () => 1_700_000_000_000 });

    const created = await svc.saveType(
      {
        key: "express_a",
        label: "  Express  ",
        description: "Fast",
        requiresAddress: true,
        requiresSchedule: true,
        minSubtotal: 25.5,
        discountPct: 10,
        sortOrder: 2,
        active: true,
      },
      orgA!.id,
    );
    expect(created).toEqual({
      id: created.id,
      publicId: created.id,
      key: "express_a",
      label: "Express",
      description: "Fast",
      requiresAddress: true,
      requiresSchedule: true,
      minSubtotal: 25.5,
      discountPct: 10,
      sortOrder: 2,
      active: true,
    });

    const updated = await svc.saveType(
      {
        publicId: created.publicId,
        key: "ignored_key",
        label: "Express Plus",
        description: null,
        requiresAddress: false,
        requiresSchedule: false,
        minSubtotal: 30,
        discountPct: 15.25,
        sortOrder: 5,
        active: false,
      },
      orgA!.id,
    );
    expect(updated).toMatchObject({
      id: created.id,
      key: "express_a",
      label: "Express Plus",
      minSubtotal: 30,
      discountPct: 15.25,
      sortOrder: 5,
      active: false,
    });

    const [bType] = await h.db.insert(s.deliveryTypes).values({
      key: "foreign_type_b",
      label: "B Type",
      organizationId: orgB!.id,
    } as never).returning();
    await expect(
      svc.saveType(
        {
          publicId: bType!.id,
          key: "foreign_type_b",
          label: "Hijack",
          requiresAddress: true,
          requiresSchedule: false,
          minSubtotal: 0,
          discountPct: 0,
          sortOrder: 0,
          active: true,
        },
        orgA!.id,
      ),
    ).rejects.toThrow(/not found/i);
    const [unchanged] = await h.db.select().from(s.deliveryTypes).where(eq(s.deliveryTypes.id, bType!.id));
    expect(unchanged!.label).toBe("B Type");
  });

  it("saveDeliveryStrategyGroup creates, updates, and rejects cross-client id", async () => {
    const [orgA, orgB] = await h.db.insert(s.organization).values([
      { name: "SGA", clientCode: "SGA_SAVE" },
      { name: "SGB", clientCode: "SGB_SAVE" },
    ] as never).returning();
    const svc = createDeliveryServiceD1(h.db, { actorId: "usr_actor", now: () => 1_700_000_000_000 });

    const created = await svc.saveDeliveryStrategyGroup(
      { name: "  Condo  ", description: "Buzz unit", active: true, sortOrder: 3 },
      orgA!.id,
    );
    expect(created).toEqual({
      id: created.id,
      name: "Condo",
      description: "Buzz unit",
      active: true,
      sortOrder: 3,
    });

    const updated = await svc.saveDeliveryStrategyGroup(
      { id: created.id, name: "High-Rise", description: null, active: false, sortOrder: 7 },
      orgA!.id,
    );
    expect(updated).toEqual({
      id: created.id,
      name: "High-Rise",
      description: null,
      active: false,
      sortOrder: 7,
    });

    const [bGroup] = await h.db.insert(s.deliveryStrategyGroups).values({
      name: "B Group",
      organizationId: orgB!.id,
    } as never).returning();
    await expect(
      svc.saveDeliveryStrategyGroup({ id: bGroup!.id, name: "Hijack" }, orgA!.id),
    ).rejects.toThrow(/not found/i);
    const [unchanged] = await h.db.select().from(s.deliveryStrategyGroups).where(eq(s.deliveryStrategyGroups.id, bGroup!.id));
    expect(unchanged!.name).toBe("B Group");
  });

  it("saveDeliveryStrategy creates, updates (pruning set when moving tags), and rejects cross-client ids", async () => {
    const [orgA, orgB] = await h.db.insert(s.organization).values([
      { name: "SA", clientCode: "SA_SAVE" },
      { name: "SB", clientCode: "SB_SAVE" },
    ] as never).returning();
    const svc = createDeliveryServiceD1(h.db, { actorId: "usr_actor", now: () => 1_700_000_000_000 });

    const grp1 = await svc.saveDeliveryStrategyGroup({ name: "Place 1" }, orgA!.id);
    const grp2 = await svc.saveDeliveryStrategyGroup({ name: "Place 2" }, orgA!.id);
    const [bGroup] = await h.db.insert(s.deliveryStrategyGroups).values({
      name: "B Place",
      organizationId: orgB!.id,
    } as never).returning();
    const [bStrat] = await h.db.insert(s.deliveryStrategies).values({
      name: "B Strat",
      groupId: bGroup!.id,
      organizationId: orgB!.id,
    } as never).returning();

    const s1 = await svc.saveDeliveryStrategy(
      { name: "  Concierge  ", description: "Front desk", chargeType: "fixed", chargeValue: 3.25, chargeBasis: "per_delivery", groupId: grp1.id },
      orgA!.id,
    );
    expect(s1).toMatchObject({
      id: s1.id,
      name: "Concierge",
      description: "Front desk",
      chargeType: "fixed",
      chargeValue: 3.25,
      active: true,
      sortOrder: 0,
      groupId: grp1.id,
      connectionId: null,
      chargeBasis: "per_delivery",
    });

    const s2 = await svc.saveDeliveryStrategy(
      { name: "Doorstep", chargeType: "none", chargeValue: 99, groupId: grp1.id },
      orgA!.id,
    );
    expect(s2.chargeValue).toBe(0);
    const connId = await svc.connectDeliveryStrategy(s1.id, [s2.id], orgA!.id);
    expect(connId).toBeTruthy();

    const moved = await svc.saveDeliveryStrategy(
      { id: s1.id, name: "Concierge Moved", chargeType: "fixed", chargeValue: 2, chargeBasis: "once", groupId: grp2.id },
      orgA!.id,
    );
    expect(moved).toMatchObject({
      id: s1.id,
      name: "Concierge Moved",
      chargeValue: 2,
      groupId: grp2.id,
      connectionId: null,
      chargeBasis: "once",
    });
    const [s2After] = await h.db.select().from(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, s2.id));
    expect(s2After!.connectionId).toBeNull();
    const remainingConns = await h.db.select().from(s.deliveryStrategyConnections).where(eq(s.deliveryStrategyConnections.id, connId!));
    expect(remainingConns).toHaveLength(0);

    await expect(
      svc.saveDeliveryStrategy({ id: bStrat!.id, name: "Hijack", chargeType: "none", chargeValue: 0, groupId: grp1.id }, orgA!.id),
    ).rejects.toThrow(/not found/i);
    await expect(
      svc.saveDeliveryStrategy({ name: "Cross Group", chargeType: "none", chargeValue: 0, groupId: bGroup!.id }, orgA!.id),
    ).rejects.toThrow(/tag not found/i);
    const [unchanged] = await h.db.select().from(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, bStrat!.id));
    expect(unchanged!.name).toBe("B Strat");
  });

  it("saveAddressTag creates, updates, and rejects cross-client id", async () => {
    const [orgA, orgB] = await h.db.insert(s.organization).values([
      { name: "ATA", clientCode: "ATA_SAVE" },
      { name: "ATB", clientCode: "ATB_SAVE" },
    ] as never).returning();
    const svc = createDeliveryServiceD1(h.db, { actorId: "usr_actor", now: () => 1_700_000_000_000 });

    const created = await svc.saveAddressTag(
      { name: "  University  ", description: "Campus", chargeType: "percent", chargeValue: 12.5, active: true },
      orgA!.id,
    );
    expect(created).toEqual({
      id: created.id,
      name: "University",
      description: "Campus",
      chargeType: "percent",
      chargeValue: 12.5,
      active: true,
      sortOrder: 0,
    });

    const updated = await svc.saveAddressTag(
      { id: created.id, name: "Campus", description: null, chargeType: "none", chargeValue: 5, active: false },
      orgA!.id,
    );
    expect(updated).toEqual({
      id: created.id,
      name: "Campus",
      description: null,
      chargeType: "none",
      chargeValue: 0,
      active: false,
      sortOrder: 0,
    });

    const [bTag] = await h.db.insert(s.addressTags).values({
      name: "B Tag Save",
      organizationId: orgB!.id,
    } as never).returning();
    await expect(
      svc.saveAddressTag({ id: bTag!.id, name: "Hijack", chargeType: "none", chargeValue: 0 }, orgA!.id),
    ).rejects.toThrow(/not found/i);
    const [unchanged] = await h.db.select().from(s.addressTags).where(eq(s.addressTags.id, bTag!.id));
    expect(unchanged!.name).toBe("B Tag Save");
  });
});
