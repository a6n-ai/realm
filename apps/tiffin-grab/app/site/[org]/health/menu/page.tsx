import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import "@/components/landing/styles/menu.css";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { DayTiffin } from "@/components/landing/menu/day-tiffin";
import { PageIntro } from "@/components/landing/public-shell";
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
  const [pub, { timezone }] = await Promise.all([menuService.getPublishedWeek("healthy", undefined, organizationId), getAppSettings()]);
  const { days, rows } = pub ? buildWeekBoard(pub, timezone, await menuService.dishPickCounts(popularSince(pub.weekStart), "healthy").then(foldPicks)) : { days: [], rows: [] };
  const tiers = days.map((d) => ({ key: d.key, label: d.label, short: d.short, date: d.date, today: d.today, popular: d.popular ?? [], tiers: rows.filter((r) => (d.dishes[r]?.length ?? 0) > 0).map((r) => ({ row: r, dishes: d.dishes[r]! })) }));

  return (
    <div className="lp-wrap lp-section">
      <PageIntro
        eyebrow={pub ? `${dateOf(pub.weekStart, 0)} to ${dateOf(pub.weekStart, 6)}` : "This week"}
        title={<>What we&rsquo;re cooking this <span className="c-accent">week.</span></>}
        lede="Subscribers pick their dishes each week from this list."
      >
        <div className="lp-actions lp-actions--start">
          <BuildTiffinLink href="/subscribe" className="lp-cta">Start a plan</BuildTiffinLink>
          <Link href="/pricing" className="lp-textlink">Sizes and rates<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
        </div>
      </PageIntro>
      {days.length > 0 ? <DayTiffin days={tiers} /> : <p className="lp-lede">The next menu is on its way. Check back shortly.</p>}
    </div>
  );
}
