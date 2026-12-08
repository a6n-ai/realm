import type { Metadata } from "next";
import { contactHoursRow, ContactPageView } from "@/components/landing/contact-page-view";
import { SupportHoursLine } from "@/components/marketing/support-hours-line";
import { contactPageData } from "@/lib/landing/contact.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.contact);
export const revalidate = 3600;
export const dynamic = "error";

export default async function ContactPage() {
  return <ContactPageView {...await contactPageData()} hours={<SupportHoursLine render={contactHoursRow} />} />;
}
