import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { d1CalendarDeps } from "../calendar/deps.d1";
import {
  autoMovePausedOn,
  moveLapsedPausesToEnd,
  movePausedTiffinsToEnd,
  nextEndOfPlanDate,
  setAutoMovePaused,
} from "../pause-auto-move.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

// 2033-01-03 is a Monday; 15:00 UTC = 10:00 EST (America/Toronto), well ahead of the 18:00 cutoff.
const NOW = Date.UTC(2033, 0, 4, 15, 0, 0);

describe("pause-auto-move.d1", () => {
  it("autoMovePausedOn and setAutoMovePaused read/flip the flag, log activity, and move lapsed pauses when turned on", async () => {
    const { order, org, user } = await seedOrder(h.db, "active");
    const deps = d1CalendarDeps(h.db);

    expect(await autoMovePausedOn(h.db, "ord_missing")).toBe(false);
    expect(await autoMovePausedOn(h.db, order.id)).toBe(false);
    await expect(setAutoMovePaused(h.db, "ord_missing", true, user.id, deps, NOW)).rejects.toThrow("Subscription not found");

    // Seed a lapsed pause on Mon 2033-01-03 and two upcoming scheduled trips on Tue/Wed.
    const [mon, tue, wed] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: org.id, deliveryDate: "2033-01-03", status: "skipped", cutoffAt: Date.UTC(2033, 0, 2, 23, 0, 0), tiffinUnits: 1 },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2033-01-04", status: "scheduled", cutoffAt: Date.UTC(2033, 0, 3, 23, 0, 0), tiffinUnits: 1 },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2033-01-05", status: "scheduled", cutoffAt: Date.UTC(2033, 0, 4, 23, 0, 0), tiffinUnits: 1 },
    ] as never).returning();
    await h.db.insert(s.subscriptionPauses).values({
      orderId: order.id,
      organizationId: org.id,
      fromDate: "2033-01-03",
      untilDate: "2033-01-03",
      deliveryDates: ["2033-01-03"],
      releasedDates: [],
      resumedAt: new Date(NOW),
    } as never);

    const enabled = await setAutoMovePaused(h.db, order.id, true, user.id, deps, NOW);
    expect(enabled).toMatchObject({ on: true, moved: 1 });
    expect(await autoMovePausedOn(h.db, order.id)).toBe(true);

    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, order.id)).orderBy(asc(s.deliveries.deliveryDate));
    expect(rows.map((r) => [r.deliveryDate, r.status])).toEqual([
      ["2033-01-03", "skipped"],
      ["2033-01-04", "scheduled"],
      ["2033-01-05", "scheduled"],
      ["2033-01-06", "scheduled"],
    ]);
    expect(rows[3]!.makeupForDeliveryId).toBe(mon!.id);
    void tue;
    void wed;

    const notes = await h.db
      .select({ note: s.orderActivities.note })
      .from(s.orderActivities)
      .where(and(eq(s.orderActivities.orderId, order.id), eq(s.orderActivities.type, "note")));
    expect(notes.some((n) => n.note === "Paused days go to the end of the plan: on")).toBe(true);

    const disabled = await setAutoMovePaused(h.db, order.id, false, user.id, deps, NOW);
    expect(disabled).toMatchObject({ on: false, moved: 0 });
    expect(await autoMovePausedOn(h.db, order.id)).toBe(false);
  });

  it("moveLapsedPausesToEnd is a no-op when no holds are lapsed, and movePausedTiffinsToEnd moves partial eating days", async () => {
    const { order, org, user } = await seedOrder(h.db, "active");
    const deps = d1CalendarDeps(h.db);

    expect(await moveLapsedPausesToEnd(h.db, order.id, deps, NOW)).toEqual({ moved: 0, oldStops: [], refreshIds: [] });

    const [thu] = await h.db.insert(s.deliveries).values({
      orderId: order.id,
      organizationId: org.id,
      deliveryDate: "2033-01-06",
      status: "scheduled",
      cutoffAt: Date.UTC(2033, 0, 5, 23, 0, 0),
      tiffinUnits: 2,
      coversDates: ["2033-01-06", "2033-01-07"],
    } as never).returning();

    const res = await movePausedTiffinsToEnd(h.db, order.id, [{ deliveryId: thu!.id, eat: "2033-01-07" }], user.id, deps, NOW);
    expect(res).toMatchObject({ moved: ["2033-01-07"], failed: [] });

    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, order.id)).orderBy(asc(s.deliveries.deliveryDate));
    expect(rows.map((r) => ({ date: r.deliveryDate, units: r.tiffinUnits, covers: r.coversDates }))).toEqual([
      { date: "2033-01-06", units: 1, covers: ["2033-01-06"] },
      { date: "2033-01-10", units: 1, covers: ["2033-01-10"] },
    ]);
  });

  it("nextEndOfPlanDate skips closed or blocked days after tail", async () => {
    const next = await nextEndOfPlanDate(
      "2033-01-05",
      new Set(["mon", "tue", "wed", "thu", "fri"]),
      (eat) => eat,
      (trip) => trip !== "2033-01-06",
      async (eat) => eat === "2033-01-07",
    );
    expect(next).toBe("2033-01-10");
  });
});
