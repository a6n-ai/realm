import { beforeEach, describe, expect, it, vi } from "vitest";

const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.entries(perm)[0]!.join(":")) }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD", maxDiscountPct: 30, minTiffinsPerWeek: 1, maxTiffinsPerWeek: 7, timezone: "America/Toronto" }) }));
vi.mock("@/app/(dashboard)/dashboard/catalog/discounts/load", () => ({ loadDiscountData: async () => ({ freqs: [], durs: [], sizes: [], strategies: [], dtos: [], categories: [] }) }));
const select = vi.fn(() => {
  const chain: Record<string, unknown> = {
    then: (done: (v: unknown) => unknown) =>
      Promise.resolve([{ publicId: "cpn_1", code: "CANARY20", kind: "public", valuePct: "20", valueAmount: null, active: true, startsAt: null, expiresAt: null }]).then(done),
  };
  for (const step of ["from", "where", "orderBy", "limit"]) chain[step] = () => chain;
  return chain;
});
vi.mock("@/db/client", () => ({ db: { select } }));

const data = await import("@/lib/catalog/catalog-rules.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("catalog discounts", () => {
  it("lists no coupon codes without discount:read, and does not read them", async () => {
    const out = await data.discountsPageData();
    expect(JSON.stringify(out)).not.toContain("CANARY20");
    expect(select).not.toHaveBeenCalled();
    expect(out.maxDiscountPct).toBe(30);
  });

  it("lists them with discount:read", async () => {
    granted.add("discount:read");
    expect(JSON.stringify(await data.discountsPageData())).toContain("CANARY20");
  });
});
