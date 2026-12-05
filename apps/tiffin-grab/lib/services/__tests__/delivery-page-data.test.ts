import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => "org_1" }));
const type = { id: 7n, publicId: "dty_1", key: "std", label: "Standard", description: undefined, requiresAddress: true, requiresSchedule: false, minSubtotal: 0, discountPct: 0, sortOrder: 1, active: true };
const listZones = vi.fn(async () => [{ id: 5n, publicId: "zon_1", name: "Core", radiusKm: 10, postalPrefixes: [], slotWindow: null, active: true, types: [type] }]);
const listTypes = vi.fn(async () => [type]);
vi.mock("@/lib/services/delivery.service", () => ({ deliveryService: { listZones, listTypes, getStoreOrigin: async () => null } }));

const { deliveryTypesPageData, deliveryZonesPageData } = await import("../delivery.page-data");

describe("delivery settings tabs", () => {
  it("zones: public ids only, plain JSON, read for the request's organization", async () => {
    const out = await deliveryZonesPageData();
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
    expect(out.zones).toEqual([{ publicId: "zon_1", name: "Core", radiusKm: 10, postalPrefixes: [], slotWindow: null, active: true, typePublicIds: ["dty_1"] }]);
    expect(out.types).toEqual([{ publicId: "dty_1", key: "std", label: "Standard", active: true }]);
    expect(listZones).toHaveBeenCalledWith({ includeInactive: true, orgId: "org_1" });
  });

  it("delivery types: public ids only, plain JSON, a missing description is null", async () => {
    const out = await deliveryTypesPageData();
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
    expect(out.types[0]).not.toHaveProperty("id");
    expect(out.types[0]).toMatchObject({ publicId: "dty_1", description: null });
    expect(listTypes).toHaveBeenCalledWith({ includeInactive: true, orgId: "org_1" });
  });
});
