import { ArrowRight } from "lucide-react";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { DayTiffin } from "@/components/landing/menu/day-tiffin";
import { DishMenu } from "@/components/landing/health/dish-menu";
import { Closing, PageHero, START } from "@/components/landing/health/sections";
import { dateOf } from "@/lib/landing/week-board";
import type { healthMenuPageDataD1 as healthMenuPageData } from "@/lib/landing/health-menu.page-data.d1";

export function HealthMenuView({ weekStart, days, dishes, meals }: Awaited<ReturnType<typeof healthMenuPageData>>) {
  return (
    <div className="lp">
      <PageHero
        script={weekStart ? `${dateOf(weekStart, 0)} to ${dateOf(weekStart, 6)},` : "The menu,"}
        title={weekStart ? "what we are cooking." : "every dish we cook."}
        lede={weekStart ? "Subscribers pick their dishes each week from this list." : "The next week is on its way. Until then, here is everything in the kitchen's rotation."}
      >
        <BuildTiffinLink href={START} className="lp-cta hg-cta--ink">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
      </PageHero>
      {days.length > 0 ? <section className="lp-wrap lp-section" aria-label={meals ? "This week" : "This week, day by day"}><DayTiffin days={days} unit={meals ? "meal" : "tiffin"} /></section> : null}
      <section className="lp-section" aria-labelledby="hg-rotation">
        <div className="lp-wrap flex flex-col gap-8">
          <h2 id="hg-rotation" className="lp-h2 hg-center">Every dish in the <span className="c-accent">rotation.</span></h2>
          {dishes.length > 0 ? <DishMenu dishes={dishes} /> : <p className="lp-lede hg-center">The dishes are on their way. Check back shortly.</p>}
        </div>
      </section>
      <Closing />
    </div>
  );
}
