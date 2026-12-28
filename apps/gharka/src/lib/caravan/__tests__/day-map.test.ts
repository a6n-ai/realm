import type { DeliveryInput, DeliveryLocation, DeliveryView } from "@caravan/sdk";
import { expect, test, vi } from "vitest";
import type { RoutesDay, Stop } from "../../dispatch/service";
import { addressLine, dayMap, sendDay } from "../day-map";

const DATE = "2026-12-28";
const stop = (deliveryId: string, address: string | null): Stop => ({
  deliveryId, orderId: `ord_${deliveryId}`, customerName: "Asha", phone: "+971500000001", planName: "Balanced", meals: "lunch", address, area: "Dubai Marina", emirate: "Dubai",
  instructions: "Gate code 1234", notes: "Call Omar", dietary: "No nuts", sizeName: "Medium", deliverySlot: "07:00-09:00", makeup: false, items: [],
});
const day = (...stops: Stop[]): RoutesDay => ({ date: DATE, today: DATE, routes: [{ key: "a", area: "Dubai Marina", emirate: "Dubai", stops }], stops: stops.length, paused: 0, noAddress: 0, customers: true });
const held = (externalId: string, line: string, location: Partial<DeliveryLocation> = {}) =>
  ({ externalId, address: { line }, location: { status: "found", point: { lat: 25.08, lng: 55.14 }, source: "lookup", ...location } }) as DeliveryView;
const client = (list: DeliveryView[]) => ({
  listDeliveries: vi.fn(async () => ({ ok: true as const, data: list })),
  putDeliveries: vi.fn(async (d: DeliveryInput[]) => ({ ok: true as const, data: d.map((x) => ({ externalId: x.externalId, result: "saved" as const })) })),
  removeDeliveries: vi.fn(async (d: { externalId: string }[]) => ({ ok: true as const, data: d.map((x) => ({ externalId: x.externalId, result: "removed" as const })) })),
});
const down = (status: number) => ({ ...client([]), listDeliveries: vi.fn(async () => ({ ok: false as const, status, error: "no" })) });

test("the driver's instructions are cut off the address", () => {
  expect(addressLine("Marina Heights, 1204, Dubai Marina, Dubai · Gate code 1234")).toBe("Marina Heights, 1204, Dubai Marina, Dubai");
  expect(addressLine("x".repeat(300))).toHaveLength(200);
  expect(addressLine("  ")).toBeNull();
  expect(addressLine(null)).toBeNull();
});

test("each stop says where it is, or why it has no pin", async () => {
  const c = client([
    held("dlv_ok", "A"),
    held("dlv_unsure", "A", { status: "doubtful" }),
    held("dlv_staff", "A", { status: "doubtful", source: "staff" }),
    held("dlv_wait", "A", { status: "pending", point: null }),
    held("dlv_lost", "A", { status: "not_found", point: null }),
    held("dlv_moved", "Old address"),
  ]);
  const map = await dayMap(day(...["dlv_ok", "dlv_unsure", "dlv_staff", "dlv_wait", "dlv_lost", "dlv_moved", "dlv_new"].map((id) => stop(id, "A")), stop("dlv_none", null)), c);
  expect(map.problem).toBeNull();
  expect(Object.fromEntries(map.stops.map((s) => [s.deliveryId, s.pin]))).toEqual({
    dlv_ok: "found", dlv_unsure: "doubtful", dlv_staff: "found", dlv_wait: "pending", dlv_lost: "not_found", dlv_moved: "unsent", dlv_new: "unsent", dlv_none: "no_address",
  });
  expect(map.stops.find((s) => s.deliveryId === "dlv_moved")?.point).toBeNull();
  // Opening the map must never start a paid lookup.
  expect(c.putDeliveries).not.toHaveBeenCalled();
});

test("the stops still show when Caravan is not connected, refuses the key or is down", async () => {
  for (const [c, problem] of [[null, "caravan_off"], [down(401), "caravan_key"], [down(0), "caravan_down"]] as const) {
    const map = await dayMap(day(stop("dlv_a", "A")), c);
    expect(map).toMatchObject({ problem, stops: [{ deliveryId: "dlv_a", pin: "unsent" }] });
    expect(await sendDay(day(stop("dlv_a", "A")), c)).toEqual({ ok: false, code: problem });
  }
});

test("sending gives Caravan the place and no customer details", async () => {
  const c = client([]);
  expect(await sendDay(day(stop("dlv_a", "Villa 1 · Gate code 1234"), stop("dlv_b", null)), c, 5_000)).toEqual({ ok: true, sent: 1, removed: 0, refused: 0 });
  expect(c.putDeliveries).toHaveBeenCalledWith([{ externalId: "dlv_a", orderRef: "ord_dlv_a", date: DATE, revision: 5, address: { line: "Villa 1", country: "AE" }, window: { from: "07:00", to: "09:00" } }]);
  expect(JSON.stringify(c.putDeliveries.mock.calls)).not.toMatch(/Asha|971500000001|1234|Omar|No nuts/);
});

test("a stop that no longer goes out is removed, and Caravan's own deliveries stay", async () => {
  const c = client([held("dlv_a", "A"), held("dlv_paused", "A"), held("cvn_by_hand", "A")]);
  expect(await sendDay(day(stop("dlv_a", "A")), c, 5_000)).toMatchObject({ removed: 1 });
  expect(c.removeDeliveries).toHaveBeenCalledWith([{ externalId: "dlv_paused", revision: 5 }]);
});
