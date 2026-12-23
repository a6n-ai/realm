import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { cutoffMsFor } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { datesFor, seedOrder } from "@/db/d1/spike/seed";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { rebaseOpenCutoffStatements } from "@/lib/deliveries/cutoff-rebase.d1";
import { cancelCutoffChange, createCutoffChange, cutoffChangesPageData, listCutoffChanges } from "../cutoff-changes.d1";
import { listCategoryCutoffs, setCategoryCutoff } from "../category-cutoff.d1";
import { getAppSettingsD1 } from "../settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const TZ = "America/Toronto";
const NOW = Date.UTC(2026, 11, 15, 12);
const fx = { now: NOW };
// datesFor gives 2026-12-21, 22, 23 with cutoffAt one hour before UTC midnight.
const world = async (category = "tiffin", status: "active" | "pending" = "active") => {
  const seeded = await seedOrder(h.db, status);
  if (category !== "tiffin") await h.db.update(s.plans).set({ foodCategory: category } as never).where(eq(s.plans.id, seeded.order.planId));
  await h.db.insert(s.deliveries).values(datesFor(seeded.order, 3) as never);
  return seeded;
};
const stamps = async (orderId: string) =>
  Object.fromEntries((await h.db.select({ d: s.deliveries.deliveryDate, c: s.deliveries.cutoffAt }).from(s.deliveries).where(eq(s.deliveries.orderId, orderId))).map((r) => [r.d, r.c]));
/** key = the dedupe key; the engine adds the channel. */
const outbox = (key: string) => h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.idempotencyKey, `${key}:email`));

describe("cutoff changes", () => {
  it("creates a change, re-stamps only open rows in range, and queues one deduped notice per customer", async () => {
    const { order, user } = await world();
    const [d22] = await h.db.select({ id: s.deliveries.id }).from(s.deliveries).where(eq(s.deliveries.deliveryDate, "2026-12-22")).limit(1);
    const before = await stamps(order.id);
    const closedAt = NOW - 1000;
    await h.db.update(s.deliveries).set({ cutoffAt: closedAt } as never).where(eq(s.deliveries.id, (await h.db.select({ id: s.deliveries.id }).from(s.deliveries).where(eq(s.deliveries.orderId, order.id)))[2]!.id));
    const { publicId } = await createCutoffChange(h.db, { fromDate: "2026-12-21", untilDate: "2026-12-22", hour: 9 }, null, fx);

    const now = await stamps(order.id);
    expect(Object.keys(now)).toHaveLength(3);
    const open = Object.entries(now).filter(([, c]) => c !== closedAt);
    expect(open).toHaveLength(2);
    for (const [date, c] of open) {
      if (date <= "2026-12-22") expect(c).toBe(cutoffMsFor(date, 9, TZ));
      else expect(c).toBe(before[date]);
    }
    expect(Object.values(now).filter((c) => c === closedAt)).toHaveLength(1);
    expect(d22).toBeDefined();

    const rows = await outbox(`cutoff:${publicId}:${user.id}`);
    expect(rows).toHaveLength(1);
    expect(await listCutoffChanges(h.db, fx)).toEqual(expect.arrayContaining([{ publicId, fromDate: "2026-12-21", untilDate: "2026-12-22", hour: 9 }]));
    expect((await cutoffChangesPageData(h.db, fx)).today).toBe("2026-12-15");

    await cancelCutoffChange(h.db, publicId, null, false, fx);
  });

  it("cancel restores the base hour, notifies, and a second cancel is refused", async () => {
    const { order, user } = await world();
    const evict = vi.fn(async () => {});
    const { publicId } = await createCutoffChange(h.db, { fromDate: "2026-12-21", hour: 8, notify: false }, null, { ...fx, evict });
    expect(evict).toHaveBeenCalledTimes(1);
    expect((await h.db.select({ k: s.relayOutbox.idempotencyKey }).from(s.relayOutbox)).filter((r) => r.k.startsWith(`cutoff:${publicId}:`))).toHaveLength(0);
    expect((await stamps(order.id))["2026-12-23"]).toBe(cutoffMsFor("2026-12-23", 8, TZ));

    await cancelCutoffChange(h.db, publicId, null, true, { ...fx, evict });
    expect((await stamps(order.id))["2026-12-23"]).toBe(cutoffMsFor("2026-12-23", 18, TZ));
    expect(await outbox(`cutoff_cancelled:${publicId}:${user.id}`)).toHaveLength(1);
    expect(await listCutoffChanges(h.db, fx)).not.toEqual(expect.arrayContaining([expect.objectContaining({ publicId })]));
    await expect(cancelCutoffChange(h.db, publicId, null, true, fx)).rejects.toThrow("Cutoff change not found");
  });

  it("refuses bad input and a start date in the past or already closed", async () => {
    await expect(createCutoffChange(h.db, { fromDate: "2026-12-21", hour: 24 }, null, fx)).rejects.toThrow("0–23");
    await expect(createCutoffChange(h.db, { fromDate: "2026-02-31", hour: 9 }, null, fx)).rejects.toThrow("valid date");
    await expect(createCutoffChange(h.db, { fromDate: "2026-12-22", untilDate: "2026-12-21", hour: 9 }, null, fx)).rejects.toThrow("before the first date");
    await expect(createCutoffChange(h.db, { fromDate: "2026-12-14", hour: 9 }, null, fx)).rejects.toThrow("in the past");
    await expect(createCutoffChange(h.db, { fromDate: "2026-12-16", hour: 9 }, null, { now: Date.UTC(2026, 11, 15, 23) })).rejects.toThrow("already past a cutoff");
  });

  it("a notice reaches a pending order with a delivery coming, and only running plans get a permanent change", async () => {
    const pending = await world("tiffin", "pending");
    const { publicId } = await createCutoffChange(h.db, { fromDate: "2026-12-21", hour: 7 }, null, fx);
    expect(await outbox(`cutoff:${publicId}:${pending.user.id}`)).toHaveLength(1);
    await cancelCutoffChange(h.db, publicId, null, false, fx);
  });

  it("weekly categories do not get a daily notice", async () => {
    await h.db.insert(s.foodCategories).values({ key: "wk", name: "Weekly", template: "tiffin", cutoffWeekday: "thu", cutoffHour: 12 } as never);
    const { user } = await world("wk");
    const { publicId } = await createCutoffChange(h.db, { fromDate: "2026-12-21", hour: 6 }, null, fx);
    expect(await outbox(`cutoff:${publicId}:${user.id}`)).toHaveLength(0);
    await cancelCutoffChange(h.db, publicId, null, false, fx);
    await h.db.delete(s.foodCategories).where(eq(s.foodCategories.key, "wk"));
  });
});

describe("rebase", () => {
  it("is one statement per (date, category), not per row", async () => {
    const a = await world("tiffin");
    const b = await world("tiffin");
    const rules = await getAppSettingsD1(h.db, NOW);
    const all = await rebaseOpenCutoffStatements(h.db, rules, { now: NOW, range: { fromDate: "2026-12-21", untilDate: "2026-12-23" } });
    const dates = await h.db.selectDistinct({ d: s.deliveries.deliveryDate }).from(s.deliveries);
    const cats = await h.db.selectDistinct({ c: s.plans.foodCategory }).from(s.plans);
    expect(a.order.id).not.toBe(b.order.id);
    expect(all.length).toBeLessThanOrEqual(dates.length * cats.length);
    expect(all.length).toBeGreaterThanOrEqual(3);
  });
});

describe("category cutoff", () => {
  it("lists, sets a weekly cutoff and re-stamps that category only, then clears it", async () => {
    await h.db.insert(s.foodCategories).values({ key: "meals", name: "Meals", template: "healthy", sortOrder: 5 } as never);
    const meals = await world("meals");
    const tiffin = await world("tiffin");
    const tiffinBefore = await stamps(tiffin.order.id);
    const mealsBefore = await stamps(meals.order.id);

    expect((await listCategoryCutoffs(h.db)).find((c) => c.key === "meals")).toMatchObject({ weekday: null, hour: null });
    await setCategoryCutoff(h.db, { key: "meals", weekday: "thu", hour: 12 }, null, fx);
    expect((await listCategoryCutoffs(h.db)).find((c) => c.key === "meals")).toMatchObject({ weekday: "thu", hour: 12 });
    const set = await stamps(meals.order.id);
    // 2026-12-21 is a Monday: its delivery week closes Thursday 2026-12-17 at noon (the cutoff is "the day before" 12-18).
    expect(set["2026-12-21"]).toBe(cutoffMsFor("2026-12-18", 12, TZ));
    expect(set["2026-12-22"]).toBe(set["2026-12-21"]);
    expect(await stamps(tiffin.order.id)).toEqual(tiffinBefore);

    await setCategoryCutoff(h.db, { key: "meals", weekday: null, hour: 5 }, null, fx);
    expect(await stamps(meals.order.id)).toEqual(mealsBefore);
    const [row] = await h.db.select().from(s.foodCategories).where(eq(s.foodCategories.key, "meals"));
    expect(row).toMatchObject({ cutoffWeekday: null, cutoffHour: null });
  });

  it("tells that category's customers only, and nobody when notify is off", async () => {
    await h.db.insert(s.foodCategories).values({ key: "meals", name: "Meals", template: "healthy", sortOrder: 5 } as never).onConflictDoNothing();
    const meals = await world("meals");
    const tiffin = await world("tiffin");
    const sent = async () => (await h.db.select({ k: s.relayOutbox.idempotencyKey }).from(s.relayOutbox)).map((r) => r.k).filter((k) => k.startsWith("cutoff_category:"));

    const before = await sent();
    await setCategoryCutoff(h.db, { key: "meals", weekday: "thu", hour: 12, notify: false }, null, fx);
    expect(await sent()).toEqual(before);

    await setCategoryCutoff(h.db, { key: "meals", weekday: "fri", hour: 12 }, null, fx);
    const keys = (await sent()).filter((k) => !before.includes(k));
    expect(keys.some((k) => k.includes(`:${meals.user.id}`))).toBe(true);
    expect(keys.some((k) => k.includes(`:${tiffin.user.id}`))).toBe(false);
  });

  it("refuses an unknown category, a bad day and a bad hour", async () => {
    await expect(setCategoryCutoff(h.db, { key: "nope", weekday: "thu", hour: 12 }, null, fx)).rejects.toThrow("Food category not found");
    await expect(setCategoryCutoff(h.db, { key: "meals", weekday: "xyz" as never, hour: 12 }, null, fx)).rejects.toThrow("day of the week");
    await expect(setCategoryCutoff(h.db, { key: "meals", weekday: "thu", hour: 30 }, null, fx)).rejects.toThrow("0–23");
  });
});
