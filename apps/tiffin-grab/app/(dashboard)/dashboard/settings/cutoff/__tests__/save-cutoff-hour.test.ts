import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { cutoffMsFor } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";

const requirePermission = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { db } = await import("@/db/client");
const { app, cutoffChanges, deliveries } = await import("@/db/schema");
const { notificationTables } = await import("@/lib/notifications/tables");
const { settingsCache } = await import("@/lib/settings");
const { appTodayIso } = await import("@/lib/dates/today");
const { makeTripOrder, resetTrips } = await import("@/lib/services/__tests__/trip-fixture");
const { saveCutoffHour } = await import("../actions");
const { saveAppSettings } = await import("../../general/actions");

const TZ = "America/Toronto";
const SUB = "SUB-CUTPAGE001";
const USER = "tcutpage";
const general = { timezone: TZ, currency: "CAD", defaultCountry: null, defaultMaxPauses: null, defaultMaxPauseDaysTotal: null, defaultMaxPauseStretchDays: null };

let original: typeof app.$inferSelect;
const stored = async () => (await db.select().from(app).limit(1))[0]!;
const mails = async () => (await db.select().from(notificationTables.notificationOutbox)).length;
const stamped = async (orderId: bigint) =>
  Object.fromEntries((await db.select().from(deliveries).where(eq(deliveries.orderId, orderId))).map((r) => [r.deliveryDate, r.cutoffAt]));
const temporaryHour = async () => {
  const tomorrow = addDaysIso(appTodayIso(TZ), 1);
  await db.insert(cutoffChanges).values({ fromDate: tomorrow, untilDate: tomorrow, hour: 12 });
  await settingsCache.evictAll();
};

beforeEach(async () => {
  await db.delete(cutoffChanges);
  await resetTrips(SUB, USER);
  original ??= await stored();
  await db.update(app).set({ cutoffHour: 18, timezone: TZ });
  await settingsCache.evictAll();
});
afterAll(async () => {
  await db.delete(cutoffChanges);
  await resetTrips(SUB, USER);
  const { id: _, ...row } = original;
  await db.update(app).set(row);
  await settingsCache.evictAll();
});

describe("saveCutoffHour", () => {
  it("stores the hour, re-stamps open deliveries and sends no mail", async () => {
    const { order, fri } = await makeTripOrder(SUB, USER);
    const frozen = Date.now() - 1000;
    await db.update(deliveries).set({ cutoffAt: frozen }).where(eq(deliveries.id, fri.id));
    const before = await mails();

    expect(await saveCutoffHour(15)).toEqual({ ok: true });

    expect(await stored()).toMatchObject({ cutoffHour: 15, timezone: TZ });
    expect(await stamped(order.id)).toEqual({ "2030-01-07": cutoffMsFor("2030-01-07", 15, TZ), "2030-01-09": cutoffMsFor("2030-01-09", 15, TZ), "2030-01-11": frozen });
    expect(await mails()).toBe(before);
    expect(requirePermission).toHaveBeenCalledWith({ settings: ["write"] });
  });

  it.each([-1, 24, 1.5, Number.NaN])("refuses %s", async (hour) => {
    expect(await saveCutoffHour(hour)).toMatchObject({ error: "Cutoff hour must be an integer 0–23" });
    expect((await stored()).cutoffHour).toBe(18);
  });
});

describe("saving General", () => {
  it("never writes the cutoff hour, even a temporary one sent by an old tab", async () => {
    await temporaryHour();
    expect(await saveAppSettings({ ...general, cutoffHour: 12 } as typeof general)).toEqual({ ok: true });
    expect((await stored()).cutoffHour).toBe(18);
  });

  it("still re-stamps open deliveries for a new timezone", async () => {
    const { order } = await makeTripOrder(SUB, USER);
    await saveAppSettings({ ...general, timezone: "America/Vancouver" });
    expect((await stamped(order.id))["2030-01-07"]).toBe(cutoffMsFor("2030-01-07", 18, "America/Vancouver"));
  });
});
