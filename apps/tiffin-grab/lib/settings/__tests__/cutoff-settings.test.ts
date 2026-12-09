// @vitest-db
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { addDaysIso } from "@foundry/commons/util/dates";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain, createServerOnlyFn: (fn: unknown) => fn };
});
vi.mock("../../../src/lib/guarded", () => ({ guard: async () => undefined }));

const { db } = await import("@/db/client");
const { app, cutoffChanges } = await import("@/db/schema");
const { getAppSettings, settingsCache } = await import("@/lib/settings");
const { appTodayIso } = await import("@/lib/dates/today");

let original: typeof app.$inferSelect;
beforeAll(async () => {
  [original] = await db.select().from(app).limit(1) as [typeof app.$inferSelect];
  await db.update(app).set({ cutoffHour: 18, timezone: "America/Toronto" });
});
afterEach(async () => {
  vi.useRealTimers();
  await db.delete(cutoffChanges);
  await settingsCache.evictAll();
});
afterAll(async () => {
  await db.update(app).set({ cutoffHour: original.cutoffHour, timezone: original.timezone });
  await settingsCache.evictAll();
});

const tomorrow = () => addDaysIso(appTodayIso("America/Toronto"), 1);

describe("getAppSettings with cutoff changes", () => {
  it("reports tomorrow's hour, the base hour and the live changes", async () => {
    await db.insert(cutoffChanges).values({ fromDate: tomorrow(), untilDate: tomorrow(), hour: 12 });
    await db.insert(cutoffChanges).values({ fromDate: tomorrow(), hour: 9, cancelledAt: Date.now() });
    await settingsCache.evictAll();
    const s = await getAppSettings();
    expect(s.cutoffHour).toBe(12);
    expect(s.baseCutoffHour).toBe(18);
    expect(s.cutoffChanges.map((c) => c.hour)).toEqual([12]);
  });

  it("works out the hour again after midnight while the rows stay cached", async () => {
    await db.insert(cutoffChanges).values({ fromDate: "2030-01-10", untilDate: "2030-01-10", hour: 12 });
    await settingsCache.evictAll();
    // 23:59 on Jan 9 in Toronto, then one minute later.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-01-10T04:59:59Z") });
    expect((await getAppSettings()).cutoffHour).toBe(12);
    vi.setSystemTime(new Date("2030-01-10T05:00:30Z"));
    expect((await getAppSettings()).cutoffHour).toBe(18);
  });

  it("puts the live hour on a catalog snapshot that was cached before the change", async () => {
    const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
    expect((await loadCatalogSnapshot()).cutoffHour).toBe(18);
    await db.insert(cutoffChanges).values({ fromDate: tomorrow(), untilDate: tomorrow(), hour: 12 });
    await settingsCache.evictAll();
    expect(await loadCatalogSnapshot()).toMatchObject({ cutoffHour: 12, standingCutoffHour: 18 });
  });

  it("keeps a temporary hour off the standing hour the website shows, but not a permanent one", async () => {
    await db.insert(cutoffChanges).values({ fromDate: tomorrow(), untilDate: tomorrow(), hour: 12 });
    await settingsCache.evictAll();
    expect(await getAppSettings()).toMatchObject({ cutoffHour: 12, standingCutoffHour: 18 });
    await db.delete(cutoffChanges);
    await db.insert(cutoffChanges).values({ fromDate: tomorrow(), hour: 16 });
    await settingsCache.evictAll();
    expect(await getAppSettings()).toMatchObject({ cutoffHour: 16, standingCutoffHour: 16 });
  });

  it("shows the hour in force on the Cutoff page", async () => {
    await db.insert(cutoffChanges).values({ fromDate: tomorrow(), untilDate: tomorrow(), hour: 12 });
    await settingsCache.evictAll();
    const { loadCutoffSettings } = await import("../../../src/lib/settings-pages.fns");
    expect(await (loadCutoffSettings as unknown as () => Promise<{ cutoffHour: number }>)()).toMatchObject({ cutoffHour: 12 });
  });
});
