import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { PageIntro, dashless } from "@/components/landing/public-shell";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { listableMealSizes } from "@/lib/catalog/types";
import { pageMeta } from "@/lib/landing/meta";
import { effectivePrice } from "@/lib/pricing";
import { getMoneyFormatter } from "@/lib/settings";
import { siteOrgId } from "@/lib/tenant/site-org";

export const metadata: Metadata = pageMeta(`Plans and Pricing | ${HEALTH_BRAND_NAME}`, "HealthGrab plans: every meal size and its rate per meal.", "/pricing");
export const revalidate = 300;
export const dynamic = "error";

export default async function HealthPricingPage({ params }: { params: Promise<{ org: string }> }) {
  const organizationId = await siteOrgId((await params).org);
  const [money, catalog] = await Promise.all([getMoneyFormatter(), loadCatalogSnapshot(organizationId)]);
  const sizes = listableMealSizes(catalog.mealSizes);
  // The snapshot holds active plans of active categories; the Health site shows those on the Health template.
  const plans = catalog.plans
    .filter((p) => p.planType === "healthy")
    .map((p) => ({ ...p, sizes: sizes.filter((m) => m.planKey === p.key && !m.trial).sort((a, b) => effectivePrice(a.basePrice, a) - effectivePrice(b.basePrice, b)) }))
    .filter((p) => p.sizes.length > 0);

  return (
    <div className="lp-wrap lp-section flex flex-col gap-10">
      <PageIntro eyebrow="Plans and pricing" title={<>One rate per <span className="c-accent">meal.</span></>} lede="Pick a size and a plan length at checkout.">
        <div className="lp-actions lp-actions--start">
          <BuildTiffinLink href="/subscribe" className="lp-cta">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
        </div>
      </PageIntro>
      {plans.length === 0 ? <p className="lp-lede">Plans are on their way. Check back shortly.</p> : null}
      {plans.map((p) => (
        <section key={p.key} className="lp-tile flex flex-col gap-3">
          <h2 className="lp-tile__title">{p.name}</h2>
          {p.description ? <p className="lp-note !mt-0">{p.description}</p> : null}
          <ul className="flex flex-col gap-2">
            {p.sizes.map((m) => (
              <li key={m.publicId} className="flex items-baseline justify-between gap-4">
                <span>{dashless(m.name)}</span>
                <strong>{money(effectivePrice(m.basePrice, m))}</strong>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
