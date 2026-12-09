import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { like } from "drizzle-orm";
import { db } from "@/db/client";
import { discounts } from "@/db/schema";
import { invalidateCatalogSnapshot } from "@/lib/catalog/load";
import { homePageData } from "../home.page-data";
import { pricingPageData } from "../pricing.page-data";

vi.mock("@/lib/web/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const PFX = "tpagecat";

const clear = async () => {
  await db.delete(discounts).where(like(discounts.key, `${PFX}%`));
  await invalidateCatalogSnapshot();
};

const savings = async () => {
  const [pricing, home] = await Promise.all([pricingPageData(), homePageData(null)]);
  return JSON.stringify({ pricing, home }, (_, v: unknown) => (typeof v === "bigint" ? String(v) : v));
};

describe("another food category's discounts on the Indian pages", () => {
  beforeAll(clear);
  afterAll(clear);

  it("change nothing on the home or pricing page", async () => {
    const before = await savings();
    const row = { foodCategory: "healthy", active: true };
    await db.insert(discounts).values([
      { ...row, key: `${PFX}_duration`, name: "Health weeks", kind: "duration", percent: "50", minWeeks: 1 },
      { ...row, key: `${PFX}_delivery`, name: "Health tier", kind: "delivery", percent: "20", minEatingDays: 2 },
    ]);
    await invalidateCatalogSnapshot();
    expect(await savings()).toBe(before);
  });
});
