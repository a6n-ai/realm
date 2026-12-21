import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string | null>();
const leases = new Set<string>();
const fetchSummary = vi.fn();

vi.mock("@/lib/runtime/lease", () => ({
  readLeaseValue: async (k: string) => store.get(k) ?? null,
  writeLeaseValue: async (k: string, v: string | null) => void store.set(k, v),
  acquireLease: async (k: string) => (leases.has(k) ? false : (leases.add(k), true)),
}));
vi.mock("@/lib/google/places", () => ({ fetchPlaceSummary: (id: string) => fetchSummary(id) }));
const config = vi.fn();
const googleConfigured = vi.fn();
vi.mock("@foundry/google-reviews", () => ({ getGoogleReviewsConfig: () => config() }));
vi.mock("@/lib/google/config", () => ({ googleConnection: { configured: () => googleConfigured() } }));
vi.mock("@/lib/payments/integrations-config", () => ({ integrationsConfigReadStore: {} }));

const { cachedReviewsSummary, reviewsConnected } = await import("../reviews");

const summary = { rating: 4.8, total: 20, reviews: [], attributionUrl: "https://maps.google.com/x" };
const HOUR = 60 * 60 * 1000;
const seed = (ageMs: number) => store.set("google-reviews:summary:P", JSON.stringify({ at: Date.now() - ageMs, summary }));

describe("cachedReviewsSummary", () => {
  beforeEach(() => {
    store.clear();
    leases.clear();
    fetchSummary.mockReset();
  });

  it("serves a fresh cache without calling Google", async () => {
    seed(HOUR);
    expect(await cachedReviewsSummary("P")).toEqual(summary);
    expect(fetchSummary).not.toHaveBeenCalled();
  });

  it("calls Google once per window, however many renders miss", async () => {
    fetchSummary.mockResolvedValue(null);
    await cachedReviewsSummary("P");
    await cachedReviewsSummary("P");
    await cachedReviewsSummary("P");
    expect(fetchSummary).toHaveBeenCalledTimes(1);
  });

  it("refreshes a stale cache and stores the result", async () => {
    seed(25 * HOUR);
    const next = { ...summary, total: 21 };
    fetchSummary.mockResolvedValue(next);
    expect(await cachedReviewsSummary("P")).toEqual(next);
    fetchSummary.mockClear();
    expect(await cachedReviewsSummary("P")).toEqual(next);
    expect(fetchSummary).not.toHaveBeenCalled();
  });

  it("keeps the old summary when Google fails, but hides it after 3 days", async () => {
    fetchSummary.mockResolvedValue(null);
    seed(25 * HOUR);
    expect(await cachedReviewsSummary("P")).toEqual(summary);
    seed(4 * 24 * HOUR);
    expect(await cachedReviewsSummary("P")).toBeNull();
  });
});

describe("reviewsConnected", () => {
  const withReviews = { ...summary, reviews: [{ author: "A", rating: 5, text: "Good", relativeTime: "a week ago" }] };
  const seedReviews = (ageMs: number) => store.set("google-reviews:summary:P", JSON.stringify({ at: Date.now() - ageMs, summary: withReviews }));
  beforeEach(() => {
    store.clear();
    config.mockReset().mockResolvedValue({ installed: true, placeId: "P", provider: "places" });
    googleConfigured.mockReset().mockResolvedValue(false);
  });

  it("needs the Google connection", async () => {
    seedReviews(HOUR);
    expect(await reviewsConnected("tiffingrab")).toBe(false);
    googleConfigured.mockResolvedValue(true);
    expect(await reviewsConnected("tiffingrab")).toBe(true);
  });

  it("is false when the connection cannot be read", async () => {
    seedReviews(HOUR);
    googleConfigured.mockRejectedValue(new Error("no database"));
    expect(await reviewsConnected("tiffingrab")).toBe(false);
  });

  it("is false while Google has given no reviews to show, so the footer never links a 404", async () => {
    googleConfigured.mockResolvedValue(true);
    expect(await reviewsConnected("tiffingrab")).toBe(false);
    store.set("google-reviews:summary:P", JSON.stringify({ at: Date.now() - HOUR, summary }));
    expect(await reviewsConnected("tiffingrab")).toBe(false);
    seedReviews(4 * 24 * HOUR);
    expect(await reviewsConnected("tiffingrab")).toBe(false);
    seedReviews(HOUR);
    expect(await reviewsConnected("tiffingrab")).toBe(true);
  });
});

describe("a Google refusal", () => {
  it("is logged once, with Google's reason", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    store.clear();
    leases.clear();
    seed(25 * HOUR);
    fetchSummary.mockReset().mockRejectedValue(new Error("Google Places refused the request: Places API (New) has not been used"));
    await cachedReviewsSummary("P");
    await cachedReviewsSummary("P");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0].join(" ")).toContain("Places API (New) has not been used");
    warn.mockRestore();
  });

  it("keeps the old summary and still waits out the window", async () => {
    store.clear();
    leases.clear();
    seed(25 * HOUR);
    fetchSummary.mockReset().mockRejectedValue(new Error("Google refused the key"));
    expect(await cachedReviewsSummary("P")).toEqual(summary);
    expect(await cachedReviewsSummary("P")).toEqual(summary);
    expect(fetchSummary).toHaveBeenCalledTimes(1);
  });
});
