import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { googleMerchantPageDataD1 } from "./settings.page-data.d1";
import { loadStoreD1 } from "./store-config.d1";
import { loadImagesD1, saveImageD1 } from "./details-store.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("Merchant Center settings on D1", () => {
  it("loads the store defaults and the page for a fresh database", async () => {
    const store = await loadStoreD1(h.db)();
    expect(store.saved).toEqual({});
    expect(store.ctx.currency).toBeTruthy();
    const page = await googleMerchantPageDataD1(h.db)();
    expect(page).toBeTruthy();
    expect(Array.isArray((page as { rows?: unknown[] }).rows ?? [])).toBe(true);
  });

  it("shows a saved listing photo", async () => {
    const [plan] = await h.db.insert(s.plans).values({ key: "gm_plan", name: "GM Plan" } as never).returning();
    const [size] = await h.db.insert(s.mealSizes).values({ key: "gm_ms1", name: "GM", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
    expect(await saveImageD1(h.db, size!.key, "https://example.test/a.jpg")).toBe(true);
    expect((await loadImagesD1(h.db))[size!.key]).toBe("https://example.test/a.jpg");
  });
});
