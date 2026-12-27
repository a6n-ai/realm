import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { loadDayDeliveries } from "@/lib/deliveries/day-deliveries.d1";
import { optimoRouteConfigSchema } from "../config.schema";

const client = vi.hoisted(() => ({
  createOrder: vi.fn(async (_payload?: { orderNo?: string }): Promise<void> => undefined),
  deleteOrder: vi.fn(async () => undefined),
  getRoutes: vi.fn(async (): Promise<unknown[]> => []),
  searchOrdersForDate: vi.fn(async (): Promise<unknown[]> => []),
  getCompletionDetails: vi.fn(async () => new Map()),
  getOrderDetails: vi.fn(async () => new Map()),
}));
vi.mock("../client", async (importOriginal) => ({ ...(await importOriginal<typeof import("../client")>()), ...client }));
vi.mock("../config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../config")>()),
  getOptimoRouteConfig: async () => optimoRouteConfigSchema.parse({ installed: true, driverCodes: { S1: "D4" } }),
}));
vi.mock("@/lib/payments/integrations-config.d1", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/payments/integrations-config.d1")>()), isInstalled: async () => false }));

const { pushDay, pushOneDelivery, previewPush, getDeliveryActivities, pushEarly, undoEarly } = await import("../push.d1");
const { pullRoutes } = await import("../pull.d1");
const { pullCompletions } = await import("../completions.d1");
const { applyCompletion, movedSourceIds } = await import("../completions.d1");
const { buildDayLedger } = await import("../ledger.d1");
const { buildDispatchRows, listKnownDrivers } = await import("../drivers.d1");
const { handleEvents } = await import("../events.d1");

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });
beforeEach(() => vi.clearAllMocks());

const DATE = "2031-03-10";
const FUTURE = Date.UTC(2031, 2, 10, 0);

async function paidDelivery(name: string, extra: Record<string, unknown> = {}) {
  const seed = await seedOrder(h.db, "active");
  await h.db.update(s.orders).set({ fullName: name }).where(eq(s.orders.id, seed.order.id));
  await h.db.insert(s.payments).values({ orderId: seed.order.id, organizationId: seed.org.id, status: "paid", method: "stripe", amount: "200.00" } as never);
  const [d] = await h.db.insert(s.deliveries).values({
    orderId: seed.order.id, organizationId: seed.org.id, deliveryDate: DATE, cutoffAt: FUTURE, status: "scheduled", tiffinUnits: 1, ...extra,
  } as never).returning();
  return { ...seed, delivery: d! };
}

describe("OptimoRoute push on D1", () => {
  it("creates what is not on a route, updates what is, flags foreign stops, and logs one activity per stop", async () => {
    const a = await paidDelivery("Ann");
    const b = await paidDelivery("Ben");
    client.getRoutes.mockResolvedValue([{ driverSerial: "S1", driverName: "Sam", stops: [{ orderNo: b.delivery.id, stopNumber: 1, address: "x" }, { orderNo: "43 Legacy Name", stopNumber: 2 }] }]);

    const preview = await previewPush(h.db, d1CalendarDeps(h.db), DATE);
    expect(preview.create.map((o) => o.orderNo)).toContain(a.delivery.id);
    expect(preview.update.map((o) => o.orderNo)).toContain(b.delivery.id);
    expect(preview.remove).toEqual([expect.objectContaining({ orderNo: "43 Legacy Name", ours: false })]);

    const res = await pushDay(h.db, d1CalendarDeps(h.db), DATE, null, [a.delivery.id, b.delivery.id]);
    expect(res).toMatchObject({ pushed: 2, failed: 0, staleCount: 1 });
    expect(client.createOrder).toHaveBeenCalledTimes(2);
    const payload = (client.createOrder.mock.calls as unknown as [Record<string, unknown>][]).map((c) => c[0]).find((p) => p.orderNo === a.delivery.id)!;
    expect(payload).toMatchObject({ operation: "MERGE", type: "D", date: DATE, customField2: "Ann" });

    const log = await getDeliveryActivities(h.db, a.delivery.id);
    expect(log).toEqual([expect.objectContaining({ type: "route_pushed", note: `Sent to OptimoRoute for ${DATE}` })]);
    const [act] = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.deliveryId, a.delivery.id));
    expect(act!.organizationId).toBe(a.org.id);
  });

  it("marks a re-push caused by a chat change with its source", async () => {
    const a = await paidDelivery("Chat Change");
    await pushOneDelivery(h.db, { ...d1CalendarDeps(h.db), source: "whatsapp" }, a.delivery.id, DATE);
    const rows = await h.db.select({ source: s.orderActivities.source }).from(s.orderActivities).where(eq(s.orderActivities.deliveryId, a.delivery.id));
    expect(rows).toEqual([{ source: "whatsapp" }]);
  });

  it("records a failed send in the log instead of throwing", async () => {
    const a = await paidDelivery("Cy");
    client.getRoutes.mockResolvedValue([]);
    client.createOrder.mockRejectedValueOnce(new Error("geocode failed"));
    const res = await pushDay(h.db, d1CalendarDeps(h.db), DATE, null, [a.delivery.id]);
    expect(res).toMatchObject({ pushed: 0, failed: 1 });
    expect((await getDeliveryActivities(h.db, a.delivery.id))[0]!.note).toBe("OptimoRoute push failed: geocode failed");
  });
});

describe("A day sent early with an earlier day's route", () => {
  const WED = "2031-03-11"; // the later day; 2031-03-11 is a Tuesday, hence the note below
  const routeDateOf = async (id: string) => (await h.db.select({ d: s.deliveries.routeDate, date: s.deliveries.deliveryDate }).from(s.deliveries).where(eq(s.deliveries.id, id)))[0]!;

  it("goes out dated for the earlier route, drops off the later day's push, and keeps its own date", async () => {
    const own = await paidDelivery("Tess");
    const later = await paidDelivery("Wes", { deliveryDate: WED });
    client.searchOrdersForDate.mockResolvedValue([{ id: "o1", data: { orderNo: later.delivery.id } }]);

    const res = await pushEarly(h.db, d1CalendarDeps(h.db), WED, DATE, null);
    expect(res).toMatchObject({ date: DATE, failed: 0 });
    expect(client.deleteOrder).toHaveBeenCalledWith(later.delivery.id);
    const payload = (client.createOrder.mock.calls as unknown as [Record<string, unknown>][]).map((c) => c[0]).find((p) => p.orderNo === later.delivery.id)!;
    expect(payload).toMatchObject({ operation: "MERGE", date: DATE });
    expect(String(payload.notes)).toMatch(/^Tuesday delivery\./);
    expect(await routeDateOf(later.delivery.id)).toEqual({ d: DATE, date: WED });

    const early = await previewPush(h.db, d1CalendarDeps(h.db), DATE);
    expect([...early.create, ...early.update].map((o) => o.orderNo)).toEqual(expect.arrayContaining([own.delivery.id, later.delivery.id]));
    const wed = await previewPush(h.db, d1CalendarDeps(h.db), WED);
    expect(wed.create.map((o) => o.orderNo)).not.toContain(later.delivery.id);
  });

  it("is left alone by the later day's route pull, and settled by the earlier day's completion pull", async () => {
    const later = await paidDelivery("Xan", { deliveryDate: WED, routeDate: DATE, routeSyncedAt: 5, routeDriverSerial: "S1" });
    client.getRoutes.mockResolvedValue([]);
    expect(await pullRoutes(h.db, WED)).toMatchObject({ cleared: 0 });
    expect((await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, later.delivery.id)))[0]).toMatchObject({ routeSyncedAt: 5, routeDriverSerial: "S1" });

    client.getRoutes.mockResolvedValue([{ driverSerial: "S1", stops: [{ id: "stop-x", orderNo: later.delivery.id }] }]);
    client.getCompletionDetails.mockResolvedValue(new Map([["stop-x", { status: "success", endTime: { unixTimestamp: 1_900_000_000 } }]]));
    const done = await pullCompletions(h.db, DATE);
    expect(done.outcomes.map((o) => o.deliveryPublicId)).toContain(later.delivery.id);
    expect((await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, later.delivery.id)))[0]).toMatchObject({ optimoCompletionStatus: "success" });
  });

  it("stays on its own day when the send fails, and goes back there on undo", async () => {
    const a = await paidDelivery("Yan", { deliveryDate: WED });
    client.searchOrdersForDate.mockResolvedValue([]);
    client.createOrder.mockImplementation(async (p?: { orderNo?: string }) => { if (p?.orderNo === a.delivery.id) throw new Error("down"); });
    expect((await pushEarly(h.db, d1CalendarDeps(h.db), WED, DATE, null)).failed).toBeGreaterThan(0);
    expect((await routeDateOf(a.delivery.id)).d).toBeNull();

    client.createOrder.mockImplementation(async () => undefined);
    await pushEarly(h.db, d1CalendarDeps(h.db), WED, DATE, null);
    expect((await routeDateOf(a.delivery.id)).d).toBe(DATE);
    client.searchOrdersForDate.mockResolvedValue([{ id: "o2", data: { orderNo: a.delivery.id } }]);
    expect(await undoEarly(h.db, DATE, null)).toMatchObject({ failed: 0 });
    expect((await routeDateOf(a.delivery.id)).d).toBeNull();
    expect(client.deleteOrder).toHaveBeenCalledWith(a.delivery.id);
  });

  it("refuses a route that is not earlier", async () => {
    await expect(pushEarly(h.db, d1CalendarDeps(h.db), DATE, WED, null)).rejects.toThrow("earlier");
  });
});

describe("OptimoRoute pull on D1", () => {
  it("stores the driver on matched deliveries, clears ones no longer on a route, and lists unknown stops", async () => {
    const on = await paidDelivery("Dee");
    const off = await paidDelivery("Eve", { routeSyncedAt: 5, routeDriverName: "Old", routeDriverSerial: "S9", routeStopNumber: 3 });
    client.getRoutes.mockResolvedValue([{ driverSerial: "S1", driverName: "Sam", stops: [{ orderNo: on.delivery.id, stopNumber: 7 }, { orderNo: "elsewhere-1", stopNumber: 8 }] }]);

    const res = await pullRoutes(h.db, DATE);
    expect(res).toMatchObject({ matched: 1, unknownOrderNos: ["elsewhere-1"] });
    expect(res.cleared).toBeGreaterThanOrEqual(1);
    expect(res.stops[0]).toMatchObject({ driverCode: "D4", stopNumber: 7 });

    const [pulled] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, on.delivery.id));
    expect(pulled).toMatchObject({ routeDriverSerial: "S1", routeDriverName: "Sam", routeStopNumber: 7 });
    expect(pulled!.routeSyncedAt).not.toBeNull();
    const [cleared] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, off.delivery.id));
    expect(cleared).toMatchObject({ routeDriverSerial: null, routeStopNumber: null, routeSyncedAt: null });
    expect((await listKnownDrivers(h.db)).find((d) => d.driverSerial === "S1")).toEqual({ driverSerial: "S1", driverName: "Sam" });
  });
});

describe("OptimoRoute pulls for a viewer who sees some clients", () => {
  it("writes and reports only their deliveries, and hides foreign stops", async () => {
    const mine = await paidDelivery("Mo");
    const theirs = await paidDelivery("Ned", { routeSyncedAt: 5, routeDriverName: "Keep", routeDriverSerial: "S8", routeStopNumber: 4 });
    client.getRoutes.mockResolvedValue([{ driverSerial: "S1", driverName: "Sam", stops: [{ orderNo: mine.delivery.id, stopNumber: 1 }, { orderNo: theirs.delivery.id, stopNumber: 2 }, { orderNo: "elsewhere-2", stopNumber: 3 }] }]);

    const res = await pullRoutes(h.db, DATE, [mine.org.id]);
    expect(res.stops.map((x) => x.deliveryPublicId)).toEqual([mine.delivery.id]);
    expect(res.unknownOrderNos).toEqual([]);
    const [other] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, theirs.delivery.id));
    expect(other).toMatchObject({ routeDriverName: "Keep", routeStopNumber: 4, routeSyncedAt: 5 });

    client.getRoutes.mockResolvedValue([{ driverSerial: "S1", stops: [{ orderNo: mine.delivery.id, id: "s1" }, { orderNo: theirs.delivery.id, id: "s2" }] }]);
    client.getCompletionDetails.mockResolvedValue(new Map([["s1", { status: "success" }], ["s2", { status: "success" }]]));
    const { pullCompletions } = await import("../completions.d1");
    const done = await pullCompletions(h.db, DATE, null, [mine.org.id]);
    expect(done.outcomes.map((o) => o.deliveryPublicId)).toEqual([mine.delivery.id]);
  });
});

describe("OptimoRoute completions on D1", () => {
  async function rowOf(deliveryId: string) {
    return (await loadDayDeliveries(h.db, DATE, "all", ["scheduled", "skipped"])).find((r) => r.delivery.id === deliveryId)!;
  }

  it("confirms a success: the day stays scheduled, stamped delivered, and the log says so", async () => {
    const a = await paidDelivery("Fay");
    const out = await applyCompletion(h.db, await rowOf(a.delivery.id), { status: "success", endTime: { unixTimestamp: 1_900_000_000 } } as never, false, null);
    expect(out).toMatchObject({ kind: "outcome", outcome: { action: "confirmed" } });
    const [d] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, a.delivery.id));
    expect(d).toMatchObject({ status: "scheduled", optimoCompletionStatus: "success", optimoCompletedAt: 1_900_000_000_000 });
    const [act] = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.deliveryId, a.delivery.id));
    expect(act).toMatchObject({ type: "route_completed", organizationId: a.org.id });
  });

  it("skips a failed drop past its cutoff, records the driver's note, and leaves a settled success alone", async () => {
    const a = await paidDelivery("Gus", { cutoffAt: 1000 });
    const out = await applyCompletion(h.db, await rowOf(a.delivery.id), { status: "failed", form: { note: "no answer" } } as never, false, null);
    expect(out).toMatchObject({ kind: "outcome", outcome: { action: "skipped", skipError: undefined } });
    const [d] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, a.delivery.id));
    expect(d).toMatchObject({ status: "skipped", optimoCompletionStatus: "failed", optimoCompletionNote: "no answer" });

    const done = await paidDelivery("Hal", { optimoCompletionStatus: "success" });
    expect(await applyCompletion(h.db, await rowOf(done.delivery.id), { status: "failed" } as never, false, null)).toEqual({ kind: "leave", reason: "Already confirmed delivered" });
  });

  it("finds source rows that already spawned a make-up", async () => {
    const a = await paidDelivery("Ivy");
    const [makeup] = await h.db.insert(s.deliveries).values({ orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2031-03-20", cutoffAt: FUTURE, status: "scheduled", makeupForDeliveryId: a.delivery.id } as never).returning();
    expect(makeup).toBeTruthy();
    const ids = Array.from({ length: 120 }, (_, i) => `none-${i}`);
    expect([...(await movedSourceIds(h.db, [a.delivery.id, ...ids]))]).toEqual([a.delivery.id]);
  });
});

describe("OptimoRoute ledger and dispatch rows on D1", () => {
  it("lists payment-held days, our stops and strangers, scoped to the viewer's clients", async () => {
    const mine = await paidDelivery("Jo");
    const other = await paidDelivery("Kim");
    client.searchOrdersForDate.mockResolvedValue([
      { id: "o1", data: { orderNo: mine.delivery.id, customField1: "" }, scheduleInformation: { driverName: "Sam", stopNumber: 2 } },
      { id: "o2", data: { orderNo: "not-ours" } },
    ]);

    const all = await buildDayLedger(h.db, DATE, "2031-03-09", "all");
    const row = all.rows.find((r) => r.deliveryPublicId === mine.delivery.id)!;
    expect(row).toMatchObject({ group: "on_route", driver: "Sam", stopNumber: 2, onLabels: true });
    expect(all.rows.some((r) => r.group === "not_ours" && r.optimoOrderNo === "not-ours")).toBe(true);

    const scoped = await buildDayLedger(h.db, DATE, "2031-03-09", [mine.org.id]);
    expect(scoped.rows.some((r) => r.deliveryPublicId === other.delivery.id)).toBe(false);
    expect(scoped.rows.some((r) => r.group === "not_ours")).toBe(false);

    const rows = await buildDispatchRows(h.db, d1CalendarDeps(h.db), DATE, [mine.org.id]);
    expect(rows.map((r) => r.orderNo)).toEqual([mine.delivery.id]);
  });
});

describe("OptimoRoute events on D1", () => {
  it("applies the driver's last word per order and ignores events for orders that are not ours", async () => {
    const a = await paidDelivery("Lu");
    const rows = await loadDayDeliveries(h.db, DATE, "all", ["scheduled", "skipped"]);
    const apply = vi.fn(async () => ({ kind: "outcome", outcome: {} }) as never);
    const deps = { loadRows: async () => rows.filter((r) => r.delivery.id === a.delivery.id), completionsFor: async () => new Map(), moved: async () => new Set<string>(), apply };
    const event = (orderNo: string, event: string) => ({ event, orderNo, orderId: `id-${orderNo}`, unixTimestamp: 1 });
    const out = await handleEvents([event(a.delivery.id, "failed"), event(a.delivery.id, "success"), event("stranger", "success"), event(a.delivery.id, "start")] as never, deps as never);
    expect(out).toEqual({ applied: 1, ignored: 3 });
    expect(apply).toHaveBeenCalledTimes(1);
    expect((apply.mock.calls[0] as unknown as [unknown, { status: string }])[1].status).toBe("success");
  });
});
