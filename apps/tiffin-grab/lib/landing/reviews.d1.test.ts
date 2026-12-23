import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReviewsSummary } from "@foundry/google-reviews";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { reviewsD1 } from "./reviews.d1";
import { reviewsWith, type ReviewsDeps } from "./reviews-core";

const DAY = 24 * 60 * 60 * 1000;
const summary = (rating: number): ReviewsSummary => ({ rating, count: 10, reviews: [], mapsUrl: null } as never);

function fake(over: Partial<ReviewsDeps> = {}, stored: { at: number; summary: ReviewsSummary } | null = null) {
  let value = stored ? JSON.stringify(stored) : null;
  const deps = {
    readLeaseValue: vi.fn(async () => value),
    writeLeaseValue: vi.fn(async (_k: string, v: string | null) => { value = v; }),
    acquireLease: vi.fn(async () => true),
    fetchPlaceSummary: vi.fn(async () => summary(4.9)),
    config: vi.fn(async () => ({ installed: true, placeId: "p1", provider: "places" })),
    access: vi.fn(async () => true),
    ...over,
  };
  return { deps, ...reviewsWith(deps) };
}

describe("reviews spend cap", () => {
  it("calls Google once when nothing is cached, then serves the cache for a day", async () => {
    const r = fake();
    expect((await r.cachedReviewsSummary("p1"))?.rating).toBe(4.9);
    expect((await r.cachedReviewsSummary("p1"))?.rating).toBe(4.9);
    expect(r.deps.fetchPlaceSummary).toHaveBeenCalledTimes(1);
  });

  it("serves the stale value when another worker holds the refresh lease or Google fails, and hides it past 3 days", async () => {
    const old = { at: Date.now() - 2 * DAY, summary: summary(4.1) };
    const held = fake({ acquireLease: vi.fn(async () => false) }, old);
    expect((await held.cachedReviewsSummary("p1"))?.rating).toBe(4.1);
    expect(held.deps.fetchPlaceSummary).not.toHaveBeenCalled();

    const failing = fake({ fetchPlaceSummary: vi.fn(async () => { throw new Error("quota"); }) }, old);
    expect((await failing.cachedReviewsSummary("p1"))?.rating).toBe(4.1);

    const ancient = fake({ acquireLease: vi.fn(async () => false) }, { at: Date.now() - 4 * DAY, summary: summary(4.1) });
    expect(await ancient.cachedReviewsSummary("p1")).toBeNull();
  });

  it("shows nothing unless the plugin is installed with a listing, and never throws", async () => {
    expect(await fake({ config: vi.fn(async () => ({ installed: false, placeId: "p1", provider: "places" })) }).summaryOrNull("tiffingrab")).toBeNull();
    expect(await fake({ config: vi.fn(async () => { throw new Error("no db"); }) }).summaryOrNull("tiffingrab")).toBeNull();
    expect(await fake({ access: vi.fn(async () => false) }).reviewsConnected("tiffingrab")).toBe(false);
  });
});

describe("reviews on D1", () => {
  let h: Awaited<ReturnType<typeof openD1>>;
  beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
  afterAll(async () => { bindDbForTests(null); await h.close(); });

  it("reads as not connected when no plugin is installed", async () => {
    const r = reviewsD1(h.db);
    expect(await r.summaryOrNull("tiffingrab")).toBeNull();
    expect(await r.reviewsConnected("healthgrab")).toBe(false);
  });
});
