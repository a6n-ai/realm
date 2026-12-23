import Link from "@/lib/web/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { makeCategoryLook } from "@/components/kit/category-look";
import { MealParts } from "@/components/landing/meal-parts";
import { dashless } from "@/components/landing/public-shell-view";
import { MealSizePrice } from "@/components/wizard/meal-size-price";
import { dropOffNote } from "@/lib/landing/llms-text";
import { sizeAnchor } from "@/lib/routing/apex";
import { formatMoney } from "@foundry/commons";
import type { sizePageDataD1 as sizePageData } from "@/lib/landing/size.page-data.d1";

export function SizePageView({ sizeKey, trial, size, item, currency, minPlan, dropOff, delivery, schemas }: Omit<NonNullable<Awaited<ReturnType<typeof sizePageData>>>, "key" | "text"> & { sizeKey: string }) {
  const money = (amount: number) => formatMoney(amount, currency);

  return (
    <>
      {schemas.map((html, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: html }} />)}
      <div className="lp-wrap lp-section flex flex-col gap-6">
        <Link href={`/pricing#${sizeAnchor(sizeKey)}`} className="lp-textlink self-start"><ArrowLeft aria-hidden className="size-4" strokeWidth={2} />All sizes and prices</Link>
        <article className="pr-size">
          {item.imageLink ? <img className="pr-size__photo" src={item.imageLink} alt={item.title} width={1448} height={1086} fetchPriority="high" /> : null}
          <div className="lp-tile pr-size__body">
            <h1 className="lp-h2">{item.title}</h1>
            <MealSizePrice meal={size} perTiffin priceClassName="text-3xl font-bold text-foreground tabular-nums" />
            <p className="lp-note !mt-0">{item.description}</p>
            {minPlan ? (
              <p className="lp-note !mt-0">
                Smallest plan: {minPlan.units} tiffins for {minPlan.weeks} {minPlan.weeks === 1 ? "week" : "weeks"}, {money(minPlan.total)} before tax. Pick your days and weeks at checkout; you see the full total before you pay.
              </p>
            ) : null}
            <MealParts parts={size.components} look={makeCategoryLook()} />
            <p className="lp-note !mt-0">{dashless(size.name)} · {size.kcalMin} to {size.kcalMax} kcal{size.proteinG != null ? ` · ${size.proteinG} g protein` : ""}</p>
            <p className="lp-note !mt-0">
              Prices are before tax. {delivery > 0 ? `Delivery is ${money(delivery)} a tiffin.` : "Delivery is free."}{dropOffNote({ dropOff, currency })}{" "}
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
