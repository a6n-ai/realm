import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import {
  HAS_HOLIDAY_EXTRA,
  HOLDS_DAY,
  MOVED_AWAY,
  POINTED_AT,
  effectiveAddress,
  handedOnIds,
  hasAddressOverride,
} from "../row-state.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("row-state.d1", () => {
  it("SQL fragments identify moved-away, holiday-extra, day-holding, and pointed-at rows in single-table selects", async () => {
    const { order } = await seedOrder(h.db, "active");
    const [plain, mergedSrc, makeupSrc, holidaySrc, cancelled] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-01", cutoffAt: 1, status: "scheduled" },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-02", cutoffAt: 1, status: "skipped" },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-03", cutoffAt: 1, status: "skipped" },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-04", cutoffAt: 1, status: "paused" },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-05", cutoffAt: 1, status: "cancelled" },
    ] as never).returning();

    const [makeup, holidayExtra] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-06", cutoffAt: 1, status: "scheduled", makeupForDeliveryId: makeupSrc!.id },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-07", cutoffAt: 1, status: "scheduled", holidayExtraForDeliveryId: holidaySrc!.id },
    ] as never).returning();
    await h.db.update(s.deliveries).set({ mergedIntoDeliveryId: plain!.id }).where(eq(s.deliveries.id, mergedSrc!.id));

    const rows = await h.db.select({
      id: s.deliveries.id,
      hasHolidayExtra: sql<number>`${HAS_HOLIDAY_EXTRA}`,
      movedAway: sql<number>`${MOVED_AWAY}`,
      holdsDay: sql<number>`${HOLDS_DAY}`,
      pointedAt: sql<number>`${POINTED_AT}`,
    }).from(s.deliveries).where(eq(s.deliveries.orderId, order.id));
    const byId = new Map(rows.map((r) => [r.id, r]));

    expect(byId.get(plain!.id)).toMatchObject({ hasHolidayExtra: 0, movedAway: 0, holdsDay: 1, pointedAt: 1 });
    expect(byId.get(mergedSrc!.id)).toMatchObject({ hasHolidayExtra: 0, movedAway: 1, holdsDay: 0, pointedAt: 0 });
    expect(byId.get(makeupSrc!.id)).toMatchObject({ hasHolidayExtra: 0, movedAway: 1, holdsDay: 0, pointedAt: 1 });
    expect(byId.get(holidaySrc!.id)).toMatchObject({ hasHolidayExtra: 1, movedAway: 1, holdsDay: 0, pointedAt: 1 });
    expect(byId.get(cancelled!.id)).toMatchObject({ hasHolidayExtra: 0, movedAway: 0, holdsDay: 0, pointedAt: 0 });
    expect(byId.get(makeup!.id)).toMatchObject({ movedAway: 0, holdsDay: 1, pointedAt: 0 });
    expect(byId.get(holidayExtra!.id)).toMatchObject({ movedAway: 0, holdsDay: 1, pointedAt: 0 });

    const holding = await h.db.select({ id: s.deliveries.id }).from(s.deliveries).where(and(eq(s.deliveries.orderId, order.id), HOLDS_DAY));
    expect(holding.map((r) => r.id).sort()).toEqual([holidayExtra!.id, makeup!.id, plain!.id].sort());
  });

  it("pure helpers compute handedOnIds, hasAddressOverride, and effectiveAddress", async () => {
    const { order } = await seedOrder(h.db, "active");
    const [tag] = await h.db.insert(s.deliveryStrategyGroups).values({ name: "Condo", active: true } as never).returning();
    const [srcA, srcB] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-08", cutoffAt: 1, status: "skipped" },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-09", cutoffAt: 1, status: "paused" },
    ] as never).returning();
    const [inherited, overridden] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-10", cutoffAt: 1 },
      {
        orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-02-11", cutoffAt: 1,
        addressLine: "99 Oak", city: "Edmonton", postalCode: "T5T5T5", deliveryTagId: tag!.id, deliveryStrategyIds: ["dsp_1"],
        makeupForDeliveryId: srcA!.id, holidayExtraForDeliveryId: srcB!.id,
      },
    ] as never).returning();

    expect(handedOnIds([inherited!, overridden!])).toEqual(new Set([srcA!.id, srcB!.id]));
    expect(hasAddressOverride(inherited!)).toBe(false);
    expect(hasAddressOverride(overridden!)).toBe(true);
    expect(effectiveAddress(inherited!, order)).toMatchObject({ fullName: order.fullName, addressLine: order.addressLine, deliveryStrategyIds: [] });
    expect(effectiveAddress(overridden!, order)).toMatchObject({ fullName: order.fullName, addressLine: "99 Oak", city: "Edmonton", deliveryTagId: tag!.id, deliveryStrategyIds: ["dsp_1"] });
  });
});
