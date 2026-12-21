import { beforeEach, describe, expect, it, vi } from "vitest";

const loaders = vi.hoisted(() => ({
  loadDayDeliveries: vi.fn(),
  loadTripDetails: vi.fn(),
  stopNotes: vi.fn(),
  foodCategoryRef: vi.fn(),
}));
vi.mock("@/lib/deliveries/day-deliveries", () => ({ loadDayDeliveries: loaders.loadDayDeliveries }));
vi.mock("@/lib/optimoroute/trip-notes", () => ({ loadTripDetails: loaders.loadTripDetails, stopNotes: loaders.stopNotes }));
vi.mock("@/lib/catalog/food-category-ref", () => ({ foodCategoryRef: loaders.foodCategoryRef }));
vi.mock("@/lib/deliveries/row-state", () => ({
  effectiveAddress: (d: { fullName: string }, o: { addressLine: string; addressUnit: string | null; city: string; postalCode: string; deliveryInstructions: string | null }) => ({
    fullName: d.fullName,
    addressLine: o.addressLine,
    addressUnit: o.addressUnit,
    city: o.city,
    postalCode: o.postalCode,
    deliveryInstructions: o.deliveryInstructions,
  }),
}));

import { setCaravanClientForTests } from "@/lib/caravan/client";
import { loadCaravanRows, syncDay } from "@/lib/caravan/sync";

const DATE = "2026-12-07";
const NOW = 1_800_000_000;

function dayRow(id: number, publicId: string) {
  return {
    delivery: { id: BigInt(id), publicId, fullName: `Customer ${publicId}` },
    order: { publicId: `ord_${publicId}`, addressLine: "123 Main St", addressUnit: "5", city: "Toronto", postalCode: "M5V 1A1", deliveryInstructions: " Ring twice " },
    foodCategory: "indian",
    customerEmail: "test@example.com",
    customerPhone: "(416) 555-0100",
    dropOff: "Apartment: Lobby",
  };
}

const view = (externalId: string) => ({ externalId });
const results = (ids: string[], result = "saved", extra: Record<string, unknown> = {}) => ids.map((externalId) => ({ externalId, result, ...extra }));

function fakeClient(held: string[] = []) {
  return {
    listDeliveries: vi.fn().mockResolvedValue({ ok: true, data: held.map(view) }),
    putDeliveries: vi.fn().mockImplementation(async (inputs: { externalId: string }[]) => ({ ok: true, data: results(inputs.map((i) => i.externalId)) })),
    removeDeliveries: vi.fn().mockImplementation(async (removals: { externalId: string }[]) => ({ ok: true, data: results(removals.map((r) => r.externalId), "removed") })),
    listRoutes: vi.fn(),
    getSchema: vi.fn(),
  };
}

function scheduled(...publicIds: string[]) {
  const rows = publicIds.map((p, i) => dayRow(i + 1, p));
  loaders.loadDayDeliveries.mockResolvedValue(rows);
  loaders.loadTripDetails.mockResolvedValue(new Map(rows.map((r) => [r.delivery.id, { units: 2, covered: [DATE], coverage: null, dishLines: [], extraTiffins: 0 }])));
}

beforeEach(() => {
  vi.clearAllMocks();
  loaders.foodCategoryRef.mockResolvedValue([{ key: "indian", name: "Indian" }]);
  loaders.stopNotes.mockImplementation((unit: string | null, note: string | null) => [unit, note].filter(Boolean).join("\n"));
  setCaravanClientForTests(null);
});

describe("loadCaravanRows", () => {
  it("reads the day the way dispatch does", async () => {
    scheduled("dlv_a");
    const [row] = await loadCaravanRows(DATE);
    expect(row).toEqual({
      deliveryPublicId: "dlv_a",
      orderPublicId: "ord_dlv_a",
      date: DATE,
      category: "Indian",
      name: "Customer dlv_a",
      phone: "(416) 555-0100",
      email: "test@example.com",
      addressLine: "123 Main St",
      addressUnit: "5",
      city: "Toronto",
      postalCode: "M5V 1A1",
      notes: "Ring twice",
      dropOff: "Apartment: Lobby",
      units: 2,
    });
  });

  it("keeps the unit and drop-off out of the notes, since Caravan has fields for them", async () => {
    scheduled("dlv_a");
    await loadCaravanRows(DATE);
    expect(loaders.stopNotes).toHaveBeenCalledWith(null, "Ring twice", expect.anything());
  });

  it("falls back to the category key when the category is unknown", async () => {
    scheduled("dlv_a");
    loaders.foodCategoryRef.mockResolvedValue([]);
    expect((await loadCaravanRows(DATE))[0]!.category).toBe("indian");
  });

  it("limits the rows to the ids given", async () => {
    scheduled("dlv_a", "dlv_b", "dlv_c");
    expect((await loadCaravanRows(DATE, ["dlv_b"])).map((r) => r.deliveryPublicId)).toEqual(["dlv_b"]);
  });
});

describe("syncDay", () => {
  it("puts the day and removes only stale dlv ones at the send revision", async () => {
    scheduled("dlv_a", "dlv_b");
    const client = fakeClient(["dlv_a", "dlv_b", "dlv_gone", "csv_x"]);
    setCaravanClientForTests(client);
    const out = await syncDay(DATE, NOW);
    expect(client.putDeliveries.mock.calls[0]![0].map((i: { externalId: string }) => i.externalId)).toEqual(["dlv_a", "dlv_b"]);
    expect(client.removeDeliveries).toHaveBeenCalledTimes(1);
    expect(client.removeDeliveries).toHaveBeenCalledWith([{ externalId: "dlv_gone", revision: NOW }]);
    expect(out).toEqual({ date: DATE, sent: 2, removed: 1, refused: [] });
  });

  it("sends every delivery at the revision it was given", async () => {
    scheduled("dlv_a");
    const client = fakeClient();
    setCaravanClientForTests(client);
    await syncDay(DATE, NOW);
    expect(client.putDeliveries.mock.calls[0]![0][0].revision).toBe(NOW);
  });

  it("reports a refused row with its reason and counts the rest", async () => {
    scheduled("dlv_a", "dlv_b", "dlv_c");
    const client = fakeClient();
    client.putDeliveries.mockResolvedValue({
      ok: true,
      data: [...results(["dlv_a"]), ...results(["dlv_b"], "invalid", { error: "address.line: required" }), ...results(["dlv_c"], "unchanged")],
    });
    setCaravanClientForTests(client);
    const out = await syncDay(DATE, NOW);
    expect(out.sent).toBe(2);
    expect(out.refused).toEqual([{ externalId: "dlv_b", error: "address.line: required" }]);
  });

  it("does not remove a refused delivery that is still scheduled", async () => {
    scheduled("dlv_a");
    const client = fakeClient(["dlv_a"]);
    client.putDeliveries.mockResolvedValue({ ok: true, data: results(["dlv_a"], "invalid", { error: "bad" }) });
    setCaravanClientForTests(client);
    await syncDay(DATE, NOW);
    expect(client.removeDeliveries).not.toHaveBeenCalled();
  });

  it("does not treat a stale result as an error", async () => {
    scheduled("dlv_a");
    const client = fakeClient();
    client.putDeliveries.mockResolvedValue({ ok: true, data: results(["dlv_a"], "stale") });
    setCaravanClientForTests(client);
    expect(await syncDay(DATE, NOW)).toMatchObject({ sent: 0, refused: [] });
  });

  it("stops before sending when the list fails", async () => {
    scheduled("dlv_a");
    const client = fakeClient();
    client.listDeliveries.mockResolvedValue({ ok: false, status: 0, error: "Could not reach Caravan" });
    setCaravanClientForTests(client);
    await expect(syncDay(DATE, NOW)).rejects.toThrow("Could not reach Caravan");
    expect(client.putDeliveries).not.toHaveBeenCalled();
    expect(client.removeDeliveries).not.toHaveBeenCalled();
  });

  it("removes nothing when the put fails", async () => {
    scheduled("dlv_a");
    const client = fakeClient(["dlv_gone"]);
    client.putDeliveries.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    setCaravanClientForTests(client);
    await expect(syncDay(DATE, NOW)).rejects.toThrow("Unauthorized");
    expect(client.removeDeliveries).not.toHaveBeenCalled();
  });

  it("throws when the remove fails", async () => {
    scheduled("dlv_a");
    const client = fakeClient(["dlv_gone"]);
    client.removeDeliveries.mockResolvedValue({ ok: false, status: 0, error: "Could not reach Caravan" });
    setCaravanClientForTests(client);
    await expect(syncDay(DATE, NOW)).rejects.toThrow("Could not reach Caravan");
  });

  it("on an empty day skips the put and still removes the stale dlv ones", async () => {
    scheduled();
    const client = fakeClient(["dlv_old", "csv_x"]);
    setCaravanClientForTests(client);
    const out = await syncDay(DATE, NOW);
    expect(client.putDeliveries).not.toHaveBeenCalled();
    expect(client.removeDeliveries).toHaveBeenCalledWith([{ externalId: "dlv_old", revision: NOW }]);
    expect(out).toEqual({ date: DATE, sent: 0, removed: 1, refused: [] });
  });

  it("with `only` sends just those and removes nothing", async () => {
    scheduled("dlv_a", "dlv_b");
    const client = fakeClient(["dlv_a", "dlv_b", "dlv_gone"]);
    setCaravanClientForTests(client);
    const out = await syncDay(DATE, NOW, ["dlv_a"]);
    expect(client.putDeliveries.mock.calls[0]![0].map((i: { externalId: string }) => i.externalId)).toEqual(["dlv_a"]);
    expect(client.removeDeliveries).not.toHaveBeenCalled();
    expect(out.removed).toBe(0);
  });

  it("defaults the revision to the current time in seconds", async () => {
    scheduled("dlv_a");
    const client = fakeClient();
    setCaravanClientForTests(client);
    const before = Math.floor(Date.now() / 1000);
    await syncDay(DATE);
    const revision = client.putDeliveries.mock.calls[0]![0][0].revision;
    expect(revision).toBeGreaterThanOrEqual(before);
    expect(revision).toBeLessThan(before + 5);
  });
});
