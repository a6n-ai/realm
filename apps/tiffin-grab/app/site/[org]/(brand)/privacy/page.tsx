import type { Metadata } from "@/lib/web/metadata";
import { PrivacyPageView } from "@/components/landing/privacy-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { SupportHoursLine } from "@/components/marketing/support-hours-line";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.privacy);
export const revalidate = 86400;
export const dynamic = "error";

export default function PrivacyPage() {
  return <PrivacyPageView hours={<SupportHoursLine render={legalHoursRow} />} />;
}
