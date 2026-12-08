import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReviewsPageView } from "@/components/landing/reviews-page-view";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { reviewsPageData } from "@/lib/landing/reviews.page-data";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.reviews);
export const revalidate = 3600;
export const dynamic = "error";

export default async function ReviewsPage() {
  const data = await reviewsPageData();
  // Not connected (or Google returned nothing): the page does not exist, same as every other review spot.
  if (!data) notFound();
  return <ReviewsPageView {...data} />;
}
