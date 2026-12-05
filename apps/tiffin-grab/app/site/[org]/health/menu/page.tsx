import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import "@/components/landing/styles/menu.css";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { DayTiffin } from "@/components/landing/menu/day-tiffin";
import { DishMenu } from "@/components/landing/health/dish-menu";
import { Closing, PageHero, START } from "@/components/landing/health/sections";
import { loadHealthDishes } from "@/lib/landing/health-dishes";
import "@/components/landing/styles/home.css";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { buildWeekBoard, dateOf } from "@/lib/landing/week-board";
import { getAppSettings } from "@/lib/settings";
import { menuService } from "@/lib/menu/menu.service";
import { siteOrgId } from "@/lib/tenant/site-org";
import { pageMeta } from "@/lib/landing/meta";

export const metadata: Metadata = pageMeta(`This Week's Menu | ${HEALTH_BRAND_NAME}`, "See this week's HealthGrab menu day by day.", "/menu");
export const revalidate = 300;
export const dynamic = "error";

// The site shows its main category only (healthy); there is no category switch.
export default async function HealthMenuPage({ params }: { params: Promise<{ org: string }> }) {
  const organizationId = await siteOrgId((await params).org);
  const [pub, { timezone }, dishes] = await Promise.all([menuService.getPublishedWeek("healthy", undefined, organizationId), getAppSettings(), loadHealthDishes(organizationId)]);
  const { days, rows } = pub ? buildWeekBoard(pub, timezone, await menuService.dishPickCounts(popularSince(pub.weekStart), "healthy").then(foldPicks)) : { days: [], rows: [] };
  const tiers = days.map((d) => ({ key: d.key, label: d.label, short: d.short, date: d.date, today: d.today, popular: d.popular ?? [], tiers: rows.filter((r) => (d.dishes[r]?.length ?? 0) > 0).map((r) => ({ row: r, dishes: d.dishes[r]! })) }));

  const meals = pub?.ordering === "quantity";

  return (
    <div className="lp">
      <PageHero
        script={pub ? `${dateOf(pub.weekStart, 0)} to ${dateOf(pub.weekStart, 6)},` : "The menu,"}
        title={pub ? "what we are cooking." : "every dish we cook."}
        lede={pub ? "Subscribers pick their dishes each week from this list." : "The next week is on its way. Until then, here is everything in the kitchen's rotation."}
      >
        <BuildTiffinLink href={START} className="lp-cta hg-cta--ink">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
      </PageHero>
      {days.length > 0 ? <section className="lp-wrap lp-section" aria-label={meals ? "This week" : "This week, day by day"}><DayTiffin days={tiers} unit={meals ? "meal" : "tiffin"} /></section> : null}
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
