import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BreadcrumbSchema } from "@/components/landing/breadcrumb-schema";
import { FaqAccordion } from "@/components/landing/faq-accordion";
import { PageIntro } from "@/components/landing/public-shell-view";
import { jsonLdScript } from "@/lib/landing/business-jsonld";
import type { FaqGroup } from "@/lib/landing/faq-list";

// FAQPage schema for search engines.
function faqJsonLd(faqs: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}

/** The FAQ page body, shared by the TiffinGrab and HealthGrab trees. `bare` leaves out the title block for a page that brings its own. */
export function FaqView({ groups, bare = false, origin }: { groups: FaqGroup[]; bare?: boolean; origin?: string }) {
  const faqs = groups.flatMap((g) => g.items.map((i) => ({ question: i.q, answer: i.a })));
  return (
    <div className="lp-wrap lp-section">
      {faqs.length > 0 ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(faqJsonLd(faqs)) }} /> : null}
      <BreadcrumbSchema name="FAQ" path="/faq" origin={origin} />
      {bare ? null : <PageIntro eyebrow="FAQ" title={<>Before you <span className="c-accent">order.</span></>} />}
      <div className="flex max-w-[820px] flex-col gap-10">
        {groups.map((g, i) => (
          <section key={g.heading} aria-labelledby={g.heading ? `faq-${i}` : undefined} className="flex flex-col gap-4">
            {g.heading ? <h2 id={`faq-${i}`} className="lp-h2 !text-[clamp(26px,3vw,34px)]">{g.heading}</h2> : null}
            <FaqAccordion items={g.items} name={`faq-${i}`} openFirst={i === 0} />
          </section>
        ))}
      </div>
      <div className="lp-actions lp-actions--start mt-6"><Link href="/contact" className="lp-textlink">Something else? Ask us<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link></div>
    </div>
  );
}
