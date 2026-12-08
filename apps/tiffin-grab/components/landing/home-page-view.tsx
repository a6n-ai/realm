import type { ReactNode } from "react";
import { preload } from "react-dom";
import { FAQS } from "@/components/landing/faqs";
import { PhoneReveal } from "@/components/landing/home/phone-reveal";
import { Bento, Faq, Flex, Hero, MenuRail, OfferBand, ReferBand, Story } from "@/components/landing/home/sections";
import { PromoPopup } from "@/components/landing/promo-popup";
import { LazyPauseDemo as PauseDemo } from "@/components/landing/stage/lazy";
import type { homePageData } from "@/lib/landing/home.page-data";
// Stock photos of dishes on our menu (Pixabay licence) until the kitchen's own shots arrive.
import homeThali from "@/public/landing/stock/dish-home-thali.jpg";
import paneerPhoto from "@/public/landing/stock/dish-paneer-butter-masala.jpg";
import spreadPhoto from "@/public/landing/stock/dish-spread.jpg";

type Slots = { schema: ReactNode; heroRating: ReactNode; delivery: ReactNode; reviews: ReactNode };

export function HomePageView({ currency, offer, offers, popup, today, referral, cutoff, cutoffTime, menu, bento, schema, heroRating, delivery, reviews }: Awaited<ReturnType<typeof homePageData>> & Slots) {
  // The hero poster is the phone LCP: fetch the right WebP from the head, ahead of CSS and scripts.
  preload("/landing/stock/hero-poster-mobile.webp", { as: "image", type: "image/webp", media: "(max-width: 767px)", fetchPriority: "high" });
  preload("/landing/stock/hero-poster.webp", { as: "image", type: "image/webp", media: "(min-width: 768px)", fetchPriority: "high" });

  return (
    <div className="lp">
      {schema}
      <Hero
        video="/landing/stock/hero.mp4"
        poster="/landing/stock/hero-poster.jpg"
        offer={offer}
        today={today}
        ctaHref={offer?.href ?? "/subscribe"}
        hasMenu={menu != null}
        rating={heroRating}
      />

      <Story />

      {offers.length > 0 ? <OfferBand promos={offers} photo={paneerPhoto} /> : null}

      {referral ? <ReferBand offer={referral} /> : null}

      <Bento {...bento} cutoff={cutoff} currency={currency} photo={homeThali} />

      {menu ? <MenuRail {...menu} cutoffTime={cutoffTime} photo={spreadPhoto} /> : null}

      <Flex cutoff={cutoff} demo={<PauseDemo cutoffTime={cutoffTime} />} />

      <section className="lp-section" aria-labelledby="tg-deliver">
        {delivery}
      </section>

      {reviews}

      <Faq items={FAQS} />

      <PhoneReveal />
      {popup ? <PromoPopup promo={popup} fallbackImage={spreadPhoto.src} /> : null}
    </div>
  );
}
