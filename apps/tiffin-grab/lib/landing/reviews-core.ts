import type { ReviewsSummary } from "@foundry/google-reviews";
import type { Brand } from "@/lib/brand";

// Places bills per call (uncapped it ran ~$3-4/day, Nov 2026). runtime_leases survives deploys, and the refresh lease
// is the spend cap: one Google call per REFRESH_MS at most.
const REFRESH_MS = 24 * 60 * 60 * 1000;
// Past this, a rating Google can no longer confirm is hidden rather than shown stale.
const MAX_STALE_MS = 3 * 24 * 60 * 60 * 1000;

const valueKey = (placeId: string) => `google-reviews:summary:${placeId}`;
const refreshKey = (placeId: string) => `google-reviews:refresh:${placeId}`;

type Cached = { at: number; summary: ReviewsSummary };

function parse(raw: string | null): Cached | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Cached;
  } catch {
    return null;
  }
}

export type ReviewsDeps = {
  readLeaseValue(key: string): Promise<string | null>;
  writeLeaseValue(key: string, value: string | null): Promise<void>;
  acquireLease(key: string, holder: string, ttlMs: number): Promise<boolean>;
  fetchPlaceSummary(placeId: string): Promise<ReviewsSummary | null>;
  /** The listing settings of one site. */
  config(site: Brand): Promise<{ installed?: boolean; placeId?: string | null; provider?: string | null }>;
  /** Google access is present. */
  access(): Promise<boolean>;
};

/** The reviews summary reads, written once; Postgres and D1 each bring their own lease, config and Google call. */
export function reviewsWith(d: ReviewsDeps) {
  async function storeReviewsSummary(placeId: string, summary: ReviewsSummary): Promise<void> {
    await d.writeLeaseValue(valueKey(placeId), JSON.stringify({ at: Date.now(), summary } satisfies Cached));
  }

  /** The only path that calls Google for a summary, outside the admin's explicit Save and test. */
  async function cachedReviewsSummary(placeId: string): Promise<ReviewsSummary | null> {
    const cached = parse(await d.readLeaseValue(valueKey(placeId)));
    const age = cached ? Date.now() - cached.at : Infinity;
    const usable = age < MAX_STALE_MS ? cached!.summary : null;
    if (age < REFRESH_MS) return usable;

    // Taken before the call and never released: a failed fetch also waits out the window.
    if (!(await d.acquireLease(refreshKey(placeId), "refresh", REFRESH_MS))) return usable;
    const fresh = await d.fetchPlaceSummary(placeId).catch((e: unknown) => {
      // Once per refresh window. The text is Google's own reason, never the token or the key.
      console.warn("Google reviews refresh failed:", e instanceof Error ? e.message : "unknown error");
      return null;
    });
    if (!fresh) return usable;
    await storeReviewsSummary(placeId, fresh);
    return fresh;
  }

  async function reviewsAccess(): Promise<boolean> {
    return d.access();
  }

  /**
   * Plugin installed, listing set, access present, and a summary the /reviews page can show. Cheap (no Google call): gates
   * links, not content. The cached summary is part of it so a Places failure never leaves a footer link to a 404.
   */
  async function reviewsConnected(site: Brand): Promise<boolean> {
    const cfg = await d.config(site).catch(() => null);
    if (!cfg?.installed || !cfg.placeId || cfg.provider !== "places" || !(await reviewsAccess())) return false;
    const cached = parse(await d.readLeaseValue(valueKey(cfg.placeId)).catch(() => null));
    return Boolean(cached && Date.now() - cached.at < MAX_STALE_MS && cached.summary.reviews.length > 0);
  }

  // Null on any failure: the header renders on static pages that prerender at build, with no DB.
  async function summaryOrNull(site: Brand): Promise<ReviewsSummary | null> {
    try {
      const cfg = await d.config(site);
      if (!cfg.installed || !cfg.placeId || cfg.provider !== "places") return null;
      return await cachedReviewsSummary(cfg.placeId);
    } catch {
      return null;
    }
  }
  return { storeReviewsSummary, cachedReviewsSummary, reviewsAccess, reviewsConnected, summaryOrNull };
}
