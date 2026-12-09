// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const h = vi.hoisted(() => ({ cookie: undefined as string | undefined }));
vi.mock("@/lib/web/headers", () => ({
  headers: async () => new Headers({ host: "app.tiffingrab.ca", "x-route": "/me/renew" }),
  cookies: async () => ({ get: (n: string) => (n === "tg_mode" && h.cookie ? { value: h.cookie } : undefined) }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { db } = await import("@/db/client");
const { orders } = await import("@/db/schema");
const { ensureSystemUser } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { toClientCatalog } = await import("@/lib/catalog/types");
const { createOrder } = await import("@/lib/orders/create-order");
const { currentMode } = await import("@/lib/mode/current-mode");
const { loadPriorSelections, loadQuickRenewForCustomer } = await import("../quick-renew.service");
const { payOrder, resetQuantity, seedHealth, startSunday } = await import("@/lib/menu/__tests__/quantity-fixtures");

const email = () => `renew-${Math.random().toString(36).slice(2)}@test.invalid`;
const contact = (e: string) => ({ email: e, fullName: "Renew Buyer", phone: `+1647555${String(Math.floor(Math.random() * 9000) + 1000)}`, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" });

async function indianOrder(e: string) {
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: "veg",
    selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "small_thali")!.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10) },
    contact: contact(e),
  } as never, {});
  const [row] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  return payOrder(row!.id);
}

async function mealOrder(e: string) {
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: "fx-health",
    selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "fx-health-meal")!.publicId, frequencyKey: "fx-health-sun-wed", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 2, startDate: startSunday(), unitsPerDelivery: [4, 3] },
    contact: contact(e),
  } as never, {});
  const [row] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  return payOrder(row!.id);
}

describe("renew follows the customer's mode", () => {
  beforeEach(async () => { h.cookie = undefined; await resetQuantity(); await seedHealth(); await ensureSystemUser(); });
  afterAll(resetQuantity);

  it("an Indian-only customer with a healthy cookie still gets the Indian quick renew while Health has no open plan", async () => {
    await resetQuantity();
    const indian = await indianOrder(email());
    h.cookie = "healthy";
    const mode = await currentMode(indian.userId!);
    expect(mode).toBe("tiffin");
    const data = await loadQuickRenewForCustomer(indian.userId!, null, mode);
    expect(data?.sourceOrderPublicId).toBe(indian.publicId);
  });

  it("an Indian-only customer with a healthy cookie renews on Health once Health has an open plan", async () => {
    const indian = await indianOrder(email());
    h.cookie = "healthy";
    expect(await currentMode(indian.userId!)).toBe("healthy");
    h.cookie = undefined;
    expect(await currentMode(indian.userId!)).toBe("tiffin");
  });

  it("with both kinds of order, each page renews its own kind", async () => {
    const e = email();
    const indian = await indianOrder(e);
    const meal = await mealOrder(e);
    expect(meal.userId).toBe(indian.userId);
    expect((await loadQuickRenewForCustomer(indian.userId!, null, "tiffin"))?.sourceOrderPublicId).toBe(indian.publicId);
    // A meal plan has no one-tap renew yet: the wizard picks days.
    expect(await loadQuickRenewForCustomer(indian.userId!, null, "healthy")).toBeNull();
  });

  it("order again on Health carries the last meal order's split", async () => {
    const meal = await mealOrder(email());
    const snap = await loadCatalogSnapshot();
    const prior = await loadPriorSelections(meal.userId!, toClientCatalog(snap), "healthy");
    expect(prior).toMatchObject({ planKey: "fx-health", frequencyKey: "fx-health-sun-wed", unitsPerDelivery: [4, 3], eatingDays: [] });
  });

  it("order again on Indian never carries a meal split", async () => {
    const indian = await indianOrder(email());
    const prior = await loadPriorSelections(indian.userId!, toClientCatalog(await loadCatalogSnapshot()), "tiffin");
    expect(prior).not.toHaveProperty("unitsPerDelivery");
  });
});
