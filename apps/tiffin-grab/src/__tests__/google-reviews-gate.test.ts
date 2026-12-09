import { beforeEach, describe, expect, it, vi } from "vitest";

// With Google Reviews off, the settings page and the save action must not reach Places.
const h = vi.hoisted(() => ({
  cfg: { installed: false, placeId: "ChIJ1", provider: "places" } as { installed: boolean; placeId?: string; provider: string },
  cachedReviewsSummary: vi.fn(async () => ({ rating: 4.5, total: 10 })),
  fetchPlaceSummary: vi.fn(async () => ({ rating: 4.5, total: 10 })),
}));

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
vi.mock("@foundry/google-reviews", () => ({
  getGoogleReviewsConfig: async () => h.cfg,
  setGoogleReviewsConfig: async () => {},
}));
vi.mock("@/lib/landing/reviews", () => ({
  cachedReviewsSummary: h.cachedReviewsSummary,
  reviewsAccess: async () => true,
  storeReviewsSummary: async () => {},
}));
vi.mock("@/lib/google/places", () => ({ fetchPlaceSummary: h.fetchPlaceSummary }));
vi.mock("@/lib/actions/staff-action", () => ({
  staffAction: async (_o: unknown, fn: () => Promise<unknown>) => {
    try {
      return { ok: true, data: await fn() };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "error" };
    }
  },
}));
vi.mock("../lib/guarded", () => ({ guard: vi.fn() }));
vi.mock("@/lib/payments/integrations-config", () => ({ integrationsConfigStore: {}, integrationsConfigReadStore: {} }));
vi.mock("@/lib/payments/site-config-store", () => ({ siteConfigStore: (s: unknown) => s }));
vi.mock("@/lib/brand", () => ({ parseSite: () => "tiffingrab" }));
vi.mock("@/lib/services/session-service", () => ({ currentUserId: async () => 1n }));
vi.mock("@/lib/identity/audit", () => ({ recordAudit: async () => {} }));
vi.mock("@/lib/landing/revalidate-site", () => ({ revalidatePublicSite: () => {} }));
vi.mock("@foundry/crm/server", () => ({}));
vi.mock("@/lib/web/navigation", () => ({}));
vi.mock("@/lib/auth/session", () => ({}));
vi.mock("@/lib/auth/visible-orgs", () => ({}));
vi.mock("@/lib/coupons/coupons.service", () => ({}));
vi.mock("@/lib/dates/request-now", () => ({}));
vi.mock("@/lib/deliveries/holidays.service", () => ({}));
vi.mock("@/lib/landing/promo-card-html", () => ({}));
vi.mock("@/lib/landing/promos", () => ({}));
vi.mock("@/lib/plugins.server", () => ({}));
vi.mock("@/lib/promotions/live", () => ({}));
vi.mock("@/lib/promotions/promotions.service", () => ({}));
vi.mock("@/lib/services/google-analytics/config", () => ({}));
vi.mock("@/lib/settings", () => ({}));

const { loadGoogleReviews } = await import("../lib/settings-misc.fns");
const { saveGoogleReviewsPlaceId } = await import("@/app/(dashboard)/dashboard/settings/google-reviews/actions");
const callLoad = () => (loadGoogleReviews as unknown as (a: { data: string }) => Promise<{ summary: unknown }>)({ data: "tiffingrab" });

beforeEach(() => {
  vi.clearAllMocks();
  h.cfg = { installed: false, placeId: "ChIJ1", provider: "places" };
});

describe("Google Reviews off", () => {
  it("the settings page makes no Places call when not installed", async () => {
    expect((await callLoad()).summary).toBeNull();
    expect(h.cachedReviewsSummary).not.toHaveBeenCalled();
  });

  it("the settings page reads reviews when installed", async () => {
    h.cfg.installed = true;
    expect((await callLoad()).summary).not.toBeNull();
  });

  it("saving a Place ID makes no Places call when not installed", async () => {
    const r = await saveGoogleReviewsPlaceId("ChIJ1");
    expect(r).toMatchObject({ error: expect.stringMatching(/not installed/i) });
    expect(h.fetchPlaceSummary).not.toHaveBeenCalled();
  });

  it("saving a Place ID checks it with Places when installed", async () => {
    h.cfg.installed = true;
    await saveGoogleReviewsPlaceId("ChIJ1");
    expect(h.fetchPlaceSummary).toHaveBeenCalledTimes(1);
  });
});
