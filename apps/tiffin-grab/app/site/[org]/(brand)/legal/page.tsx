import type { Metadata } from "@/lib/web/metadata";
import { LegalHubView } from "@/components/landing/legal-hub-view";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.legal);
export const revalidate = 86400;
export const dynamic = "error";

export default function LegalHubPage() {
  return <LegalHubView />;
}
