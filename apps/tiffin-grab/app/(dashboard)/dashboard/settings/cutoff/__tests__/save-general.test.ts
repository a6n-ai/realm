import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { cutoffMsFor } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";

const requirePermission = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));

const { db } = await import("@/db/client");
const { app, cutoffChanges, deliveries } = await import("@/db/schema");
const { settingsCache } = await import("@/lib/settings");
const { appTodayIso } = await import("@/lib/dates/today");
const { makeTripOrder, resetTrips } = await import("@/lib/services/__tests__/trip-fixture");
const { saveAppSettings } = await import("../../general/actions");

const TZ = "America/Toronto";
const SUB = "SUB-CUTPAGE001";
const USER = "tcutpage";
const general = { timezone: TZ, currency: "CAD", defaultCountry: null, defaultMaxPauses: null, defaultMaxPauseDaysTotal: null, defaultMaxPauseStretchDays: null };

let original: typeof app.$inferSelect;
const stored = async () => (await db.select().from(app).limit(1))[0]!;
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
