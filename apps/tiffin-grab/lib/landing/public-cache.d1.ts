import type { Db } from "@/db/d1/client";
import { publicPagesCache } from "@/lib/landing/public-cache.shared";
import { revalidatePublicSiteD1 } from "@/lib/landing/revalidate-site.d1";

export async function evictPublicPagesD1(db: Db): Promise<void> {
  await publicPagesCache.evictAll();
  revalidatePublicSiteD1(db);
}
