import { buildMetadata } from "@/lib/seo";
import { metadataToHead } from "@/lib/seo/meta-to-head";

/** Title, description, share cards and the canonical link (from NEXT_PUBLIC_SITE_URL) for one public page. */
export function pageHead(page: { title: string; description: string; path: string; noIndex?: boolean }) {
  return metadataToHead(buildMetadata(page));
}
