import { publicPagesCache } from "@/lib/landing/public-cache.shared";
import { revalidatePublicSite } from "@/lib/landing/revalidate-site";

export { publicPagesCache };
export async function evictPublicPages(): Promise<void> {
  await publicPagesCache.evictAll();
  revalidatePublicSite();
}
