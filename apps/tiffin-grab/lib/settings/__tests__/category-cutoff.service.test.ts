import { cutoffMsFor } from "@foundry/commons";
import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { deliveries, orders } from "@/db/schema";
import { resetQuantity, seedHealth } from "@/lib/menu/__tests__/quantity-fixtures";
import { makeTripOrder, resetTrips } from "@/lib/services/__tests__/trip-fixture";
import { notificationTables } from "@/lib/notifications/tables";
import { getAppSettings } from "@/lib/settings";
import { listCategoryCutoffs, setCategoryCutoff } from "../category-cutoff.service";

// Runs against the DB test project.
describe("setCategoryCutoff", () => {
  it("saves a weekly cutoff, exposes it to settings, and clears it again", async () => {
    const [first] = await listCategoryCutoffs();
    expect((await listCategoryCutoffs()).map((c) => c.key)).not.toContain("tiffin");
    try {
      await setCategoryCutoff({ key: first!.key, weekday: "thu", hour: 18, notify: false }, null);
      expect((await getAppSettings()).weeklyCutoffs[first!.key]).toEqual({ weekday: "thu", hour: 18 });
    } finally {
      await setCategoryCutoff({ key: first!.key, weekday: null, hour: 18, notify: false }, null);
    }
    expect((await getAppSettings()).weeklyCutoffs[first!.key]).toBeUndefined();
  });

  it("refuses an hour outside 0 to 23", async () => {
    await expect(setCategoryCutoff({ key: "tiffin", weekday: "thu", hour: 24 }, null)).rejects.toThrow(/0–23/);
  });
});

describe("re-stamping on a weekly cutoff", () => {
  const RUN = "category-cutoff";
  afterAll(async () => {
    await setCategoryCutoff({ key: "healthy", weekday: null, hour: null, notify: false }, null);
    for (const id of [RUN, `${RUN}-t`]) await resetTrips(id, `${id}.`);
    await resetQuantity();
  });

  it("moves only that category's open rows", async () => {
    for (const id of [RUN, `${RUN}-t`]) await resetTrips(id, `${id}.`);
    const health = await seedHealth();
    const mine = await makeTripOrder(RUN, `${RUN}.`);
    const tiffin = await makeTripOrder(`${RUN}-t`, `${RUN}-t.`);
    await db.update(orders).set({ planId: health.planId }).where(eq(orders.id, mine.order.id));
    await db.update(deliveries).set({ cutoffAt: 1 }).where(eq(deliveries.id, mine.fri.id));

    await setCategoryCutoff({ key: "healthy", weekday: "thu", hour: 18, notify: false }, null);

    const at = async (id: bigint) => (await db.select({ at: deliveries.cutoffAt }).from(deliveries).where(eq(deliveries.id, id)))[0]!.at;
    // MON is 2030-01-07, so the Thursday before is the 3rd.
    const thu = cutoffMsFor("2030-01-04", 18, (await getAppSettings()).timezone);
    expect([await at(mine.mon.id), await at(mine.wed.id)]).toEqual([thu, thu]);
    expect(await at(mine.fri.id)).toBe(1);
    expect(await at(tiffin.mon.id)).toBe(tiffin.mon.cutoffAt);
  });

  it("emails that category's customers unless notify is off", async () => {
    for (const id of [RUN, `${RUN}-t`]) await resetTrips(id, `${id}.`);
    const health = await seedHealth();
    const mine = await makeTripOrder(RUN, `${RUN}.`);
    const tiffin = await makeTripOrder(`${RUN}-t`, `${RUN}-t.`);
    await db.update(orders).set({ planId: health.planId }).where(eq(orders.id, mine.order.id));
    const outbox = notificationTables.notificationOutbox;
    const sent = (userId: bigint) => db.select().from(outbox).where(like(outbox.dedupeKey, `cutoff_category:healthy:%:${userId}:%`));

    await setCategoryCutoff({ key: "healthy", weekday: "thu", hour: 18, notify: false }, null);
    expect(await sent(mine.order.userId!)).toHaveLength(0);

    await setCategoryCutoff({ key: "healthy", weekday: "fri", hour: 12 }, null);
    const rows = await sent(mine.order.userId!);
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows[0]!.payload)).toContain("12:00 pm on the Friday before it starts");
    expect(await sent(tiffin.order.userId!)).toHaveLength(0);
    await db.delete(outbox).where(like(outbox.dedupeKey, "cutoff_category:%"));
  });
});
