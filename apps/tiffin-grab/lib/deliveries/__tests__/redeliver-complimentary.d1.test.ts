import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { grantComplimentaryTiffin } from "../calendar/complimentary";
import { redeliverTrip } from "../calendar/redeliver";
import { NOW_2029, seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const all = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const redeliver = (id: string, deps = testDeps()) => redeliverTrip(h.db, id, "usr_x", deps, NOW_2029);
const grant = (orderId: string, input: Parameters<typeof grantComplimentaryTiffin>[2], deps = testDeps()) => grantComplimentaryTiffin(h.db, orderId, input, "usr_x", deps, NOW_2029);

describe("redeliverTrip", () => {
  it("re-delivers a failed trip on the next open day as a make-up carrying the same tiffins", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07", covers: ["2030-01-07", "2030-01-08"], units: 2 }]);
    const res = await redeliver(mon!.id);
    expect(res).toMatchObject({ targetDate: "2030-01-08", merged: false, oldStop: { publicId: mon!.id } });
    const rows = await all(order.id);
    expect(rows.find((r) => r.id === mon!.id)!.status).toBe("skipped");
    expect(rows.find((r) => r.deliveryDate === "2030-01-08")).toMatchObject({ status: "scheduled", makeupForDeliveryId: mon!.id, tiffinUnits: 2, coversDates: ["2030-01-07", "2030-01-08"] });
  });

  it("merges onto a scheduled trip even past the 3-tiffin cap (our failure, not the customer's)", async () => {
    const { rows: [mon, tue] } = await seedRows(h.db, [
      { date: "2030-01-07", covers: ["2030-01-07", "2030-01-08"], units: 2 },
      { date: "2030-01-08", covers: ["2030-01-08", "2030-01-09"], units: 2 },
    ]);
    const res = await redeliver(mon!.id);
    expect(res.merged).toBe(true);
    const [t] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, tue!.id));
    expect(t!.tiffinUnits).toBe(4);
  });

  it("skips a holiday, and refuses a trip that is not scheduled", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-10", status: "skipped" }]);
    await h.db.insert(s.holidays).values({ organizationId: org.id, date: "2030-01-08", name: "Closed" } as never);
    expect((await redeliver(mon!.id)).targetDate).toBe("2030-01-09");
    const held = (await all(order.id)).find((r) => r.deliveryDate === "2030-01-10")!;
    await expect(redeliver(held.id)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("grantComplimentaryTiffin", () => {
  it("adds a free tiffin on an open day, counts it, logs it and returns the notice", async () => {
    const { order, rows } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await grant(order.id, { date: "2030-01-14", note: " Late delivery ", notify: true });
    expect(res.reopened).toBe(false);
    expect(res.notice).toMatchObject({ date: "2030-01-14", reason: "Late delivery", dedupeKey: `order_complimentary:${res.deliveryId}` });
    const row = (await all(order.id)).find((r) => r.id === res.deliveryId)!;
    expect(row).toMatchObject({ deliveryDate: "2030-01-14", status: "scheduled", tiffinUnits: 1, coversDates: ["2030-01-14"], complimentaryNote: "Late delivery" });
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o!.complimentaryTiffins).toBe(1);
    void rows;
  });

  it("reopens a finished plan", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.orders).set({ status: "completed" }).where(eq(s.orders.id, order.id));
    expect((await grant(order.id, { date: "2030-01-14", note: "Sorry", notify: false })).reopened).toBe(true);
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o!.status).toBe("active");
  });

  it("refuses a day that already has a delivery, another plan's day and a pending payment", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-14" }]);
    await expect(grant(order.id, { date: "2030-01-14", note: "x", notify: false })).rejects.toThrow(/already has a delivery/);
    await expect(grant(order.id, { date: "2030-01-15", note: "x", notify: false }, testDeps({ otherOn: { "2030-01-15": "2030-01-01" } }))).rejects.toThrow(/another plan/);
    await expect(grant(order.id, { date: "2030-01-15", note: "x", notify: false }, testDeps({ payments: ["awaiting_payment"] }))).rejects.toThrow(/Payment is still pending/);
  });

  it("a missed delivery gets one free tiffin, not two", async () => {
    const { order, rows: [past] } = await seedRows(h.db, [{ date: "2029-11-20" }]);
    await grant(order.id, { date: "2030-01-14", note: "first", notify: false, forDeliveryId: past!.id });
    await expect(grant(order.id, { date: "2030-01-15", note: "again", notify: false, forDeliveryId: past!.id })).rejects.toThrow(/already has a free tiffin/);
    expect((await all(order.id)).filter((r) => r.complimentaryForDeliveryId === past!.id)).toHaveLength(1);
  });

  it("two grants for the same day at once: exactly one lands", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const out = await Promise.allSettled([grant(order.id, { date: "2030-01-14", note: "a", notify: false }), grant(order.id, { date: "2030-01-14", note: "b", notify: false })]);
    expect(out.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect((await all(order.id)).filter((r) => r.deliveryDate === "2030-01-14")).toHaveLength(1);
  });
});
