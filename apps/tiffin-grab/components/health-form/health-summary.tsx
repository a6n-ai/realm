"use client";

import { useFormatMoney } from "@/components/app-currency";
import { Divider, Skeleton } from "@/components/kit";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { formatDateOnly } from "@/lib/format/datetime";
import { mealCheckoutFacts } from "@/lib/health-form/meal-form";
import type { PricingResult } from "@/lib/pricing";
import type { WizardSelections } from "@/lib/wizard/selections";

type Props = {
  catalog: ClientCatalogSnapshot;
  s: WizardSelections;
  result: PricingResult | null;
  names: Record<string, string>;
  mealsPerWeek?: number;
  loading?: boolean;
};

/** The Health price card. It lists the server's lines itself because the wizard's Invoice is titled "Your tiffin receipt". */
export function HealthSummary({ catalog, s, result, names, mealsPerWeek, loading = false }: Props) {
  const money = useFormatMoney();
  const facts = mealCheckoutFacts(catalog, s, names, mealsPerWeek);
  const plan = catalog.plans.find((x) => x.key === s.planKey)?.name;
  const size = catalog.mealSizes.find((x) => x.publicId === s.mealSizeId)?.name;
  const trial = facts?.perWeek.includes("trial");
  return (
    <section aria-label="Your plan" className="c-glass-card flex flex-col gap-3 rounded-[20px] p-4 text-sm">
      <div className="min-w-0">
        <p className="text-footnote font-semibold text-muted-foreground">Your plan</p>
        <p className="text-headline leading-tight font-semibold tracking-[-0.02em]">{size ?? plan ?? "Your meals"}</p>
      </div>
      {facts ? (
        <ul className="flex flex-col gap-1 text-muted-foreground">
          <li>{trial ? facts.perWeek : `${facts.perWeek} x ${s.durationWeeks} ${s.durationWeeks === 1 ? "week" : "weeks"}`}</li>
          {facts.split ? <li>{facts.split}</li> : null}
          {s.startDate ? <li>{facts.firstArrives} {formatDateOnly(s.startDate, { mode: "weekdayMd" })}</li> : null}
          {facts.dishes.map((d) => <li key={d.date}>{d.date}: {d.lines.join(", ")}</li>)}
        </ul>
      ) : null}
      <Divider />
      {result ? (
        <div className="flex flex-col gap-1.5">
          <ul className="flex flex-col gap-1.5">
            {result.lineItems.map((li) => (
              <li key={li.label} className="flex justify-between gap-2"><span className="text-muted-foreground">{li.label}</span><span className="nums">{money(li.amount)}</span></li>
            ))}
            <li className="flex justify-between gap-2 text-muted-foreground"><span>Subtotal</span><span className="nums">{money(result.subtotal)}</span></li>
            {result.adjustments.map((d) => (
              <li key={d.label} className="flex justify-between gap-2 text-primary"><span>{d.label}</span><span className="nums">−{money(d.amount)}</span></li>
            ))}
          </ul>
          {(result.taxLines ?? []).map((t) => (
            <div key={t.name} className="flex justify-between gap-2 text-muted-foreground"><span>{t.name} ({t.ratePct}%)</span><span className="nums">{money(t.amount)}</span></div>
          ))}
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-base font-bold tracking-wide uppercase">Total</span>
            <span className="nums text-2xl font-bold text-primary">{money(result.total)}</span>
          </div>
        </div>
      ) : loading ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <p className="text-muted-foreground">Your price shows here once your meals and delivery are set.</p>
      )}
    </section>
  );
}
