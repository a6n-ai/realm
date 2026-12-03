import { ViewTransition } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { makeCategoryLook } from "@/components/kit/category-look";
import { MealParts } from "@/components/landing/meal-parts";
import { dashless } from "@/components/landing/public-shell";
import { MealSizePrice } from "@/components/wizard/meal-size-price";
import { BRAND_NAME } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { loadDetails, loadImages } from "@/lib/google/merchant/details-store";
import { buildProducts, listedSizes } from "@/lib/google/merchant/products";
import { breadcrumbJsonLd, jsonLdScript, productJsonLd } from "@/lib/landing/business-jsonld";
import { paidDropOff } from "@/lib/landing/live-figures";
import { dropOffNote } from "@/lib/landing/llms-text";
import { pageMeta } from "@/lib/landing/meta";
import { publicOrigin, sizeAnchor, sizePath } from "@/lib/routing/apex";
import { getAppSettings, getMoneyFormatter } from "@/lib/settings";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import "@/components/landing/styles/pricing.css";

export const revalidate = 300;
export const dynamic = "error";
// Nothing renders at build time (CI has no DB); each size is rendered on first visit, then cached.
export function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ org: string; size: string }> };

// The same inputs and builder the Merchant Center sync uses, so the page shows what the listing says.
const load = cache(async (key: string) => {
  const [catalog, trial, { currency }, details, images] = await Promise.all([loadCatalogSnapshot(), getTrialSettings(), getAppSettings(), loadDetails(), loadImages()]);
  const listed = listedSizes(catalog, trial).find((s) => s.key === key);
  const item = buildProducts({ catalog, trial, currency, origin: publicOrigin(), details, images }).items.find((i) => i.offerId === key);
  return listed && item ? { ...listed, item, catalog, currency } : null;
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const found = await load((await params).size);
  if (!found) return {};
  return pageMeta(`${found.item.title} | ${BRAND_NAME}`, found.item.description.slice(0, 160), sizePath(found.key));
}

export default async function MealSizePage({ params }: Params) {
  const found = await load((await params).size);
  if (!found) notFound();
  const { item, size, trial, catalog, currency } = found;
  const money = await getMoneyFormatter();
  const origin = publicOrigin();
  const path = sizePath(found.key);
  const delivery = Number(item.shippingMicros) / 1e6;
  return (
    <>
      {[breadcrumbJsonLd(origin, item.title, path), productJsonLd(item, origin, path)].map((d, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(d) }} />)}
      <div className="lp-wrap lp-section flex flex-col gap-6">
        <Link href={`/pricing#${sizeAnchor(found.key)}`} transitionTypes={["nav-back"]} className="lp-textlink self-start"><ArrowLeft aria-hidden className="size-4" strokeWidth={2} />All sizes and prices</Link>
        <article className="pr-size">
          {item.imageLink ? <img className="pr-size__photo" src={item.imageLink} alt={item.title} width={1448} height={1086} /> : null}
          <div className="lp-tile pr-size__body">
            <h1 className="lp-h2">{item.title}</h1>
            <ViewTransition name={`size-price-${found.key}`} share="size-price" default="none">
              <div className="w-fit"><MealSizePrice meal={size} perTiffin priceClassName="text-3xl font-bold text-foreground tabular-nums" /></div>
            </ViewTransition>
            <p className="lp-note !mt-0">{item.description}</p>
            <MealParts parts={size.components} look={makeCategoryLook()} />
            <p className="lp-note !mt-0">{dashless(size.name)} · {size.kcalMin} to {size.kcalMax} kcal{size.proteinG != null ? ` · ${size.proteinG} g protein` : ""}</p>
            <p className="lp-note !mt-0">
              Prices are before tax. {delivery > 0 ? `Delivery is ${money(delivery)} a tiffin.` : "Delivery is free."}{dropOffNote({ dropOff: paidDropOff(catalog), currency })}{" "}
              Made fresh and delivered across the GTA. <Link prefetch={false} href="/delivery-policy" className="underline underline-offset-4">Delivery policy</Link>.
              Prepared food cannot be returned. <Link prefetch={false} href="/refund-policy" className="underline underline-offset-4">Refund policy</Link>.
            </p>
            <div className="lp-actions lp-actions--start">
              <Link prefetch={false} href={`/subscribe?${new URLSearchParams({ p: size.planKey, m: size.publicId })}`} className="lp-cta">{trial ? "Start a trial" : "Subscribe"}<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></Link>
            </div>
          </div>
        </article>
      </div>
    </>
  );
}
