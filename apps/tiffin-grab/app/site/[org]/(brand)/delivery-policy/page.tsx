import type { Metadata } from "@/lib/web/metadata";
import { DeliveryPolicyPageView } from "@/components/landing/delivery-policy-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { SupportHoursLine } from "@/components/marketing/support-hours-line";
import { deliveryPolicyPageData } from "@/lib/landing/delivery-policy.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.deliveryPolicy);
export const revalidate = 3600;
export const dynamic = "error";

export default async function DeliveryPolicyPage() {
  return <DeliveryPolicyPageView {...await deliveryPolicyPageData()} hours={<SupportHoursLine render={legalHoursRow} />} />;
}
