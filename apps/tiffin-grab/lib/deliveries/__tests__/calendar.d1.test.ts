import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder, datesFor } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { Calendar, CalendarChangedError } from "../calendar/calendar";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

async function seedCalendar(n = 3) {
  const { order } = await seedOrder(h.db, "active");
  await h.db.insert(s.deliveries).values(datesFor(order, n) as never);
  return order;
}

describe("Calendar", () => {
  it("commits inserts, updates, extras and a move as one batch, and memory mirrors the database", async () => {
    const order = await seedCalendar(3);
    const cal = (await Calendar.load(h.db, order.id, Date.now()))!;
    const [a, b] = [...cal.deliveries.values()].sort((x, y) => x.deliveryDate.localeCompare(y.deliveryDate));
    const made = cal.insert({ deliveryDate: "2027-02-01", cutoffAt: 1, coversDates: ["2027-02-01"], tiffinUnits: 1, makeupForDeliveryId: a!.id });
    cal.setExtras(made.id, ["2027-02-01"]);
    cal.update(b!.id, { status: "skipped", mergedIntoDeliveryId: made.id });
    cal.insertMove({ fromDeliveryId: b!.id, toDeliveryId: made.id, fromEatDate: b!.deliveryDate, toEatDate: "2027-02-01" });
    cal.activity({ deliveryId: made.id, type: "note", note: "hi" });
    await cal.commit();
    expect(cal.pending).toBe(0);
    const again = (await Calendar.load(h.db, order.id))!;
    expect(again.snapshot()).toEqual(cal.snapshot());
    expect(again.extraDates(made.id)).toEqual(["2027-02-01"]);
  });

  it("aborts the whole batch when a delivery changed after it was read", async () => {
    const order = await seedCalendar(2);
    const cal = (await Calendar.load(h.db, order.id, Date.now()))!;
    const [a, b] = [...cal.deliveries.values()];
    cal.update(a!.id, { status: "skipped" });
    cal.insert({ deliveryDate: "2027-03-01", cutoffAt: 1 });
    await h.db.update(s.deliveries).set({ tiffinUnits: 9, updatedAt: Date.now() + 5 }).where(eq(s.deliveries.id, b!.id));
    await expect(cal.commit()).rejects.toBeInstanceOf(CalendarChangedError);
    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, order.id));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === a!.id)!.status).toBe("scheduled");
  });

  it("aborts when the lock was lost", async () => {
    const order = await seedCalendar(1);
    const cal = (await Calendar.load(h.db, order.id))!;
    cal.update([...cal.deliveries.keys()][0]!, { status: "skipped" });
    await expect(cal.commit(async () => false)).rejects.toBeInstanceOf(CalendarChangedError);
  });

  it("a failing statement rolls back the earlier ones (unique date)", async () => {
    const order = await seedCalendar(1);
    const cal = (await Calendar.load(h.db, order.id))!;
    const only = [...cal.deliveries.values()][0]!;
    cal.update(only.id, { status: "skipped" });
    cal.insert({ deliveryDate: only.deliveryDate, cutoffAt: 1 });
    await expect(cal.commit()).rejects.toThrow();
    const [row] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, only.id));
    expect(row!.status).toBe("scheduled");
  });
});
