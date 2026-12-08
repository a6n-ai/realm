import { getCloudflareContext } from "@opennextjs/cloudflare";
import { computeCacheKey } from "@opennextjs/cloudflare/overrides/internal";
import r2IncrementalCache, { PREFIX_ENV_NAME } from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import { D1NextModeTagCache } from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";

// OpenNext keys cache entries by build id. Page and "use cache" entries must (build-hashed chunks, action ids);
// fetch() data need not, and losing it on every deploy re-billed Google Places.
export const DATA_BUILD_ID = "data";

export function buildIdFor(cacheType: string | undefined, buildId: string | undefined): string | undefined {
  return cacheType === "fetch" ? DATA_BUILD_ID : buildId;
}

type R2Cache = typeof r2IncrementalCache;

export const r2CacheKeepingData: R2Cache = Object.assign(Object.create(r2IncrementalCache) as R2Cache, {
  getR2Key(key: string, cacheType?: string): string {
    const env = getCloudflareContext().env as unknown as Record<string, string | undefined>;
    return computeCacheKey(key, {
      prefix: env[PREFIX_ENV_NAME],
      buildId: buildIdFor(cacheType, process.env.OPEN_NEXT_BUILD_ID),
      cacheType: cacheType as Parameters<typeof computeCacheKey>[1]["cacheType"],
    });
  },
});

/** Revalidation times outlive builds too, or a fetch entry kept across a deploy misses a tag revalidated before it. */
class BuildlessTagCache extends D1NextModeTagCache {
  protected override getBuildId(): string {
    return "tags";
  }
}

export const d1TagCacheKeepingData = new BuildlessTagCache();
