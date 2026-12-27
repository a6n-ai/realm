import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { listCustomerOrderActivities, listOrderActivities } from "@/lib/orders/orders.service.d1";
import { moveTiffinFor, pauseDaysFor, resumeDaysFor, type Change } from "../customer-changes.d1";
import { NOW_2029, seedRows, seedTrips, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const change = (userId: string | null): Change => ({ caller: { userId, staff: null }, deps: testDeps(), now: NOW_2029 });
const seed = () => seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId)).orderBy(s.deliveries.deliveryDate);
const every = (c: Change, orderId: string, deliveryId: string) => [
  () => pauseDaysFor(h.db, c, orderId, ["2030-01-07"]),
  () => resumeDaysFor(h.db, c, orderId, "all"),
  () => moveTiffinFor(h.db, c, deliveryId, "2030-01-09"),
];

describe("customer changes", () => {
  it.each([
    ["another customer's order", "usr_stranger"],
    ["a signed-out caller", null],
  ])("refuses %s", async (_, userId) => {
    const m = await seed();
    const before = await rows(m.order.id);
    for (const call of every(change(userId), m.order.id, m.rows[0]!.id)) await expect(call()).rejects.toThrow(/not found/i);
    expect(await rows(m.order.id)).toEqual(before);
  });

  it("refuses while payment is under review", async () => {
    const m = await seed();
    await h.db.insert(s.payments).values({ orderId: m.order.id, organizationId: m.org.id, amount: "200.00", method: "etransfer", status: "pending_verification" } as never);
    const before = await rows(m.order.id);
    for (const call of every(change(m.order.userId), m.order.id, m.rows[0]!.id)) await expect(call()).rejects.toThrow("You can edit your plan once we confirm your payment.");
    expect(await rows(m.order.id)).toEqual(before);
  });

  it("refuses a trial", async () => {
    const m = await seed();
    await h.db.update(s.orders).set({ trialLength: 2 }).where(eq(s.orders.id, m.order.id));
    const c = change(m.order.userId);
    await expect(pauseDaysFor(h.db, c, m.order.id, ["2030-01-07"])).rejects.toThrow("A trial can only have its dishes edited.");
    await expect(moveTiffinFor(h.db, c, m.rows[0]!.id, "2030-01-09")).rejects.toThrow("A trial can only have its dishes edited.");
  });

  it("pauses, resumes and moves for the plan's own customer, recorded under their name", async () => {
    const m = await seed();
    const c = change(m.order.userId);
    const paused = await pauseDaysFor(h.db, c, m.order.id, ["2030-01-07"]);
    expect(paused).toEqual({ paused: ["2030-01-07"], skipped: [], whole: ["2030-01-07"], movedToEnd: [], tooLate: [], stuck: [] });
    expect(await resumeDaysFor(h.db, c, m.order.id, ["2030-01-07"])).toEqual({ resumed: ["2030-01-07"], reclosed: [] });
    expect(await moveTiffinFor(h.db, c, m.rows[0]!.id, "2030-01-09", { note: (d) => `Moved by chat to ${d}` })).toEqual({ merged: false, carriedOn: "2030-01-09" });
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, m.order.id));
    expect(acts.every((a) => a.createdBy === m.order.userId)).toBe(true);
    expect(acts.some((a) => a.note === "Moved by chat to 2030-01-09")).toBe(true);
  });

  it.each(["whatsapp" as const, undefined])("records where the change came from: %s", async (source) => {
    const m = await seedTrips(h.db);
    const c: Change = { ...change(m.order.userId), deps: { ...testDeps(), source } };
    // Tue off the Mon+Tue truck: that tiffin moves to the end of the plan.
    expect((await pauseDaysFor(h.db, c, m.order.id, ["2030-01-08"])).movedToEnd).toEqual(["2030-01-08"]);
    await pauseDaysFor(h.db, c, m.order.id, ["2030-01-09", "2030-01-10"]);
    await resumeDaysFor(h.db, c, m.order.id, "all");
    await moveTiffinFor(h.db, c, m.fri.id, "2030-01-15", { from: "2030-01-11", note: (d) => `Moved by chat to ${d}` });
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, m.order.id));
    expect(acts.some((a) => a.note?.endsWith("the end of the plan"))).toBe(true);
    expect(acts.some((a) => a.note?.startsWith("Moved by chat"))).toBe(true);
    expect([...new Set(acts.map((a) => a.source))]).toEqual([source ?? null]);
    // Both order logs hand it to the view.
    for (const log of [await listOrderActivities(h.db, m.order.id, "all", { finance: true }), await listCustomerOrderActivities(h.db, m.order.userId!, { finance: true }, "all")]) {
      expect([...new Set(log.map((a) => a.source))]).toEqual([source ?? null]);
    }
  });
});
