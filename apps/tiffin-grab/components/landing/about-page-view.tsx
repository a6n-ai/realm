import Link from "@/lib/web/link";
import { ArrowRight } from "lucide-react";
import { BreadcrumbSchema } from "@/components/landing/breadcrumb-schema";
import { PageIntro } from "@/components/landing/public-shell-view";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { jsonLdScript } from "@/lib/landing/business-jsonld";

import type { aboutPageDataD1 as aboutPageData } from "@/lib/landing/about.page-data.d1";

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

export function AboutPageView({ origin, stats, steps, promises, areas, aboutLd }: Awaited<ReturnType<typeof aboutPageData>>) {
  return (
    <div className="lp-wrap lp-section flex flex-col gap-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(aboutLd) }} />
      <BreadcrumbSchema name="About" path="/about" origin={origin} />
      <PageIntro
        eyebrow="About TiffinGrab"
        title={<>Home food, cooked <span className="c-accent">this morning.</span></>}
        lede="We cook dal, sabzi and roti in small batches every morning, pack them the same day and bring them to your door across the Greater Toronto Area."
      />

      {stats.length ? (
        <section aria-label="TiffinGrab in numbers">
          <ul className="grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
            {stats.map((s) => (
              <li key={s.label} className="lp-tile gap-1">
                <strong className="text-[clamp(32px,4vw,48px)] leading-none font-bold tracking-[-0.04em] text-(--primary-text,var(--primary)) tabular-nums">{s.n}</strong>{" "}
                <span className="text-sm text-muted-foreground">{s.label}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="about-day" className="flex flex-col gap-6">
        <h2 id="about-day" className="lp-h2">How a tiffin gets <span className="c-accent">to you.</span></h2>
        <ol className="grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="lp-tile gap-2">
              <span className="lp-kicker">Step {i + 1}</span>{" "}
              <h3 className="lp-tile__title">{s.title}</h3>{" "}
              <p className="m-0 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="about-promise" className="flex flex-col gap-6">
        <h2 id="about-promise" className="lp-h2">What you can <span className="c-accent">count on.</span></h2>
        <ul className="lp-list max-w-[820px]">
          {promises.map((p) => (
            <li key={p.title} className="lp-list__row">
              <span>
                <strong>{p.title}</strong>{" "}
                <span className="text-sm text-muted-foreground">{p.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {areas.length ? (
        <section aria-labelledby="about-areas" className="flex max-w-[820px] flex-col gap-4">
          <h2 id="about-areas" className="lp-h2">Where we <span className="c-accent">deliver.</span></h2>
          <p className="lp-lede">{areas.length} areas across the GTA today: {and(areas)}.</p>
          <div className="lp-actions lp-actions--start">
            <Link href="/locations" className="lp-textlink">Check your area on the map<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="about-band" className="lp-band">
        <h2 id="about-band" className="lp-h2">Ready when <span className="c-accent">you are.</span></h2>
        <p className="lp-lede">Pick your meal size and days. You see the total before you pay.</p>
        <div className="lp-actions lp-actions--start">
          <BuildTiffinLink href="/subscribe" className="lp-cta">Build my tiffin<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
          <Link href="/menu" className="lp-textlink">This week&apos;s menu<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
        </div>
      </section>
    </div>
  );
}
