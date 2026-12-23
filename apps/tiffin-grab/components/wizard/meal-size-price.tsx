"use client";

import { effectivePrice } from "@/lib/pricing";
import { useFormatMoney } from "@/components/app-currency";
import type { ClientMealSizeView } from "@/lib/catalog/types";

// The one was/now price renderer, so the discount treatment cannot drift between surfaces.
export function MealSizePrice({
  meal,
  priceClassName = "text-sm font-medium",
  perTiffin = false,
  stacked = false,
}: {
  meal: Pick<ClientMealSizeView, "basePrice" | "discountType" | "discountValue">;
  priceClassName?: string;
  /** So a list price is never read as a weekly total. */
  perTiffin?: boolean;
  stacked?: boolean;
}) {
  const money = useFormatMoney();
  const unit = perTiffin ? <span className="text-muted-foreground text-footnote font-medium">/tiffin</span> : null;
  if (stacked) {
    return (
      <span className="nums flex shrink-0 flex-col items-end leading-none">
        {meal.discountType !== "none" && <span className="text-muted-foreground mb-1 text-xs line-through">{money(meal.basePrice)}</span>}
        <span className={priceClassName}>{money(meal.discountType === "none" ? meal.basePrice : effectivePrice(meal.basePrice, meal))}</span>
        {unit && <span className="mt-1">{unit}</span>}
      </span>
    );
  }
  if (meal.discountType === "none") {
    return <span className="nums flex items-baseline gap-1"><span className={priceClassName}>{money(meal.basePrice)}</span>{unit}</span>;
  }
  const discounted = effectivePrice(meal.basePrice, meal);
  return (
    <span className="nums flex items-baseline gap-1.5">
      <span className="text-muted-foreground text-xs line-through">{money(meal.basePrice)}</span>
      <span className={priceClassName}>{money(discounted)}</span>
      {unit}
    </span>
  );
}
