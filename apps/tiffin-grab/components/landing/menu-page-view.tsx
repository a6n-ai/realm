import { formatMoney } from "@foundry/commons";
import Link from "@/lib/web/link";
import Image from "@/lib/web/image";
import thaliPhoto from "@/public/landing/meals/5-items-thali.jpg";
import { ArrowRight, Download } from "lucide-react";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { DayTiffin } from "@/components/landing/menu/day-tiffin";
import { PageIntro } from "@/components/landing/public-shell-view";
import { WeekBoard } from "@/components/landing/week-board";
import { MetaViewContent } from "@/components/meta/meta-view-content";
import { dateOf } from "@/lib/landing/week-board";

import type { menuPageDataD1 as menuPageData } from "@/lib/landing/menu-page.page-data.d1";


export function MenuPageView({ weekStart, days, rows, weekend, tiffinDays, dishNames, fromRate, currency, schemas }: Awaited<ReturnType<typeof menuPageData>>) {
  return (
    <div className="lp-wrap lp-section">
      {schemas.map((html, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: html }} />)}
      <MetaViewContent contentIds={dishNames.length ? dishNames : ["weekly-menu"]} contentName="Weekly menu" />
      <PageIntro
        eyebrow={weekStart ? `${dateOf(weekStart, 0)} to ${dateOf(weekStart, 6)}` : "This week"}
        title={<>What we’re cooking this <span className="c-accent">week.</span></>}
        lede="Subscribers pick their dishes each week from this list."
      >
        <div className="lp-actions lp-actions--start">
          <BuildTiffinLink className="lp-cta">Build my tiffin</BuildTiffinLink>
          <Link href="/pricing" className="lp-textlink">Sizes and rates<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
        </div>
      </PageIntro>
      {days.length > 0 || weekend ? (
        <>
          <div className="mn-main">
          {days.length > 0 ? <DayTiffin days={tiffinDays} /> : null}
          <section className="mn-close" aria-label="Start a plan">
            <figure className="mn-card">
              <Image src={thaliPhoto} alt="The 5 Item Thali: rice, rotis, two curries and dal in steel bowls on a wooden board" placeholder="blur" sizes="(max-width: 1023px) 100vw, 480px" />
              <div className="mn-card__band">
                {fromRate != null ? <p className="lp-from lp-from--lg"><span>From</span><strong>{formatMoney(fromRate, currency)}</strong><span>a tiffin</span></p> : <p className="lp-from lp-from--lg"><strong>Your tiffin, your way.</strong></p>}
                <BuildTiffinLink className="lp-cta">Build my tiffin</BuildTiffinLink>
              </div>
            </figure>
          </section>
          </div>
          <details className="mn-week">
            <summary>See the whole week</summary>
            <a href="/menu/weekly/pdf" className="lp-textlink mn-week__pdf">Download PDF<Download aria-hidden className="size-4" strokeWidth={2} /></a>
            <WeekBoard days={days} rows={rows} weekend={weekend} />
          </details>
        </>
      ) : (
        <p className="lp-lede">The next menu is on its way. Check back shortly.</p>
      )}
    </div>
  );
}
