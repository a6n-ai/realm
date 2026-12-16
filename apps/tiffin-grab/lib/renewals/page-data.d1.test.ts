import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
let allowed = true;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));
vi.mock("@/lib/auth/guards.d1", () => ({ can: async () => allowed }));

import { deliveryChargesPageDataD1, deliveryTypesPageDataD1, deliveryZonesPageDataD1 } from "@/lib/services/delivery.page-data.d1";
import { menuPageDataD1 } from "@/lib/menu/menu.page-data.d1";
import { renewalCountsD1, renewalCustomerPageDataD1, renewalPlanListD1, renewalsFrameD1 } from "./renewals.page-data.d1";
import { parseRenewalsFilter } from "./filters";

let h: Awaited<ReturnType<typeof openD1>>;
let orgId: string;
let userId: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  const a = await seedRows(h.db, [{ date: "2031-04-01" }]);
  orgId = a.org.id;
  userId = a.order.userId!;
  await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, orgId));
  current = { user: { id: userId, role: "admin", platformRole: null }, session: { activeOrganizationId: orgId } };
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("delivery pages on D1", () => {
  it("serves the three editors for the default client", async () => {
    const charges = await deliveryChargesPageDataD1(h.db);
    expect(charges.baseCharge).toBe(0);
    const zones = await deliveryZonesPageDataD1(h.db);
    expect(zones.mapStyleUrl).toBe("/api/map/style");
    expect(Array.isArray(zones.zones)).toBe(true);
    expect((await deliveryTypesPageDataD1(h.db)).types).toBeDefined();
  });

  it("refuses a staff member with no client picked", async () => {
    const before = current;
    current = { user: { id: userId, role: "admin", platformRole: null }, session: { activeOrganizationId: null } };
    await expect(deliveryZonesPageDataD1(h.db)).rejects.toThrow(/organization/i);
    current = before;
  });
});

describe("customer menu on D1", () => {
  it("says nothing is released when no week is published", async () => {
    expect(await menuPageDataD1(h.db, userId, undefined, "tiffin" as never)).toEqual({ released: false });
  });
});

describe("renewals pages on D1", () => {
  it("builds the frame, counts and list for a viewer who may see money", async () => {
    const frame = await renewalsFrameD1(h.db, {});
    expect(frame.canFinance).toBe(true);
    const f = parseRenewalsFilter({});
    const counts = await renewalCountsD1(h.db, f);
    expect(counts.renewedNotPaid).not.toBeNull();
    const list = await renewalPlanListD1(h.db, f, 1, 25);
    expect(Array.isArray(list.rows)).toBe(true);
  });

  it("nulls the money for a viewer without wallet or finance access", async () => {
    allowed = false;
    const f = parseRenewalsFilter({});
    expect((await renewalCountsD1(h.db, f)).renewedNotPaid).toBeNull();
    for (const r of (await renewalPlanListD1(h.db, f, 1, 25)).rows) {
      expect(r.walletCoins).toBeNull();
      expect(r.totalSpent).toBeNull();
    }
    allowed = true;
  });

  it("has no renewals page for an unknown customer", async () => {
    expect(await renewalCustomerPageDataD1(h.db, "nobody")).toBeNull();
  });
});
