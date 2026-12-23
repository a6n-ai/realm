import { NavRatingView } from "@/components/landing/nav-rating-view";
import { HeroRatingView, LandingReviewsView } from "@/components/landing/review-stars";
import type { Brand } from "@/lib/brand";
import { summaryOrNull } from "@/lib/wire/landing-pages.d1";

export { ReviewCard, ReviewStars } from "@/components/landing/review-stars";

export async function NavRating({ site }: { site: Brand }) {
  return <NavRatingView summary={await summaryOrNull(site)} />;
}

export async function HeroRating({ site }: { site: Brand }) {
  return <HeroRatingView summary={await summaryOrNull(site)} />;
}

export async function LandingReviews({ site }: { site: Brand }) {
  return <LandingReviewsView summary={await summaryOrNull(site)} />;
}
