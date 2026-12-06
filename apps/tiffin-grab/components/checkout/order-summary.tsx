import { useFormatMoney } from "@/components/app-currency";
import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import type { ReactNode } from "react";
import Link from "next/link";
import type { PricingResult } from "@/lib/pricing";
import type { WizardSelections } from "@/lib/wizard/selections";
import { Divider, Pill } from "@/components/kit";
import { DATE_SHORT } from "@/components/kit/date-formats";
import type { mealCheckoutFacts } from "@/lib/health-form/meal-form";

const DAY_LABEL: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export function startLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return null;
  return DATE_SHORT.format(Date.UTC(y, m - 1, d));
}


// Display only: every amount comes straight from the server's PricingResult.
export function OrderSummary({
  selections,
  result,
  editHref,
  onEdit,
  diet,
  mealName,
  addons,
  baseline,
  deliveryType,
  startNote,
  plain = false,
  deliverTo,
  meals,
  children,
}: {
  selections: WizardSelections;
  result: PricingResult | null;
  editHref?: string;
  /** Stays on the page (quick renew's Plan step) instead of linking to the edit route. */
  onEdit?: () => void;
  diet?: string;
  mealName?: string | null;
  /** Add-ons riding in every tiffin. */
  addons?: { name: string; qty: number }[];
  /** Plan/baseline name, e.g. Veg. */
  baseline?: string | null;
  /** e.g. "3-day delivery · Mon Wed Fri". */
  deliveryType?: string | null;
  /** Why the start date is not sooner, e.g. after a running plan. */
  startNote?: string | null;
  /** Inside a sheet that already has the card surface and the "Your order" title. */
  plain?: boolean;
  /** Where and who, once checkout has them; Change goes back to that step. */
  deliverTo?: { address: string; window?: string | null; phone?: string | null; onChange: () => void };
  /** A meal plan's wording; without it the days wording below is unchanged. */
  meals?: NonNullable<ReturnType<typeof mealCheckoutFacts>>;
  children?: ReactNode;
}) {
  const money = useFormatMoney();
  const days = (selections.eatingDays ?? []).toSorted((a, b) => WEEK_DAYS.indexOf(a) - WEEK_DAYS.indexOf(b));
  const weeks = selections.durationWeeks;
  const perWeek = days.length;
  const start = startLabel(selections.startDate);
  const qty = result
    ? meals
      ? selections.trialDays == null
        ? `${meals.perWeek} × ${weeks} ${weeks === 1 ? "week" : "weeks"} = ${meals.total(result.tiffinCount)}`
        : meals.total(result.tiffinCount)
      : perWeek > 0 && weeks > 0
        ? `${perWeek} tiffins a week × ${weeks} ${weeks === 1 ? "week" : "weeks"} = ${result.tiffinCount} tiffins`
        : `${result.tiffinCount} tiffins`
    : null;

  return (
    <section aria-label="Your order" className={plain ? undefined : "c-glass-card rounded-[24px] p-5"}>
      <div className="flex items-center justify-between gap-2">
        {plain ? <span /> : <h2 className="text-muted-foreground text-footnote font-semibold tracking-[0.02em]">Your order</h2>}
        {onEdit ? (
          <button type="button" onClick={onEdit} className="text-primary -my-2 -mr-2 inline-flex min-h-11 items-center px-2 text-footnote font-semibold">Edit</button>
        ) : (
          <Link href={editHref!} transitionTypes={["nav-back"]} className="text-primary -my-2 -mr-2 inline-flex min-h-11 items-center px-2 text-footnote font-semibold">Edit</Link>
        )}
      </div>
      <div className="mt-1 space-y-2 text-footnote">
        {(mealName || diet) && <p className="text-title-2 leading-tight font-bold tracking-[-0.03em]">{mealName ?? diet}</p>}
        {baseline && <p className="text-muted-foreground">{baseline}</p>}
        {addons && addons.length > 0 && (
          <p aria-label="Add-ons">
            {addons.map((a) => `+ ${a.name}${a.qty > 1 ? ` ×${a.qty}` : ""}`).join(" · ")}
            <span className="text-muted-foreground"> in every tiffin</span>
          </p>
        )}
        {deliveryType && <p className="text-muted-foreground">{deliveryType}</p>}
        {!meals && perWeek > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5" aria-label="Eating days">
            {days.map((d) => (
              <Pill key={d} tone="save" size="sm" className="!text-foreground">{DAY_LABEL[d] ?? d}</Pill>
            ))}
          </div>
        )}
        {qty && <p className="nums font-medium">{qty}</p>}
        {meals?.split && <p className="nums text-muted-foreground">{meals.split}</p>}
        {result?.deliveryCount ? (
          <p className="nums text-muted-foreground">
            {result.deliveryCount} {result.deliveryCount === 1 ? "delivery" : "deliveries"}
            {!meals && result.deliveryCount < result.tiffinCount ? " · some tiffins share a trip" : ""}
          </p>
        ) : null}
        {meals && meals.dishes.length > 0 && (
          <ul aria-label="Chosen dishes" className="grid gap-0.5">
            {meals.dishes.map((d) => <li key={d.date}>{d.date}: {d.lines.join(", ")}</li>)}
          </ul>
        )}
        {start && <p className="text-muted-foreground">Starts {start}</p>}
        {start && startNote && <p className="text-muted-foreground text-footnote text-pretty">{startNote}</p>}
        {deliverTo && (
          <div className="flex items-start justify-between gap-3 pt-1">
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium text-pretty">To {deliverTo.address}</p>
              {deliverTo.window && <p className="text-muted-foreground">Arrives {deliverTo.window}</p>}
              {deliverTo.phone && <p className="text-muted-foreground nums">{deliverTo.phone}</p>}
            </div>
            <button type="button" onClick={deliverTo.onChange} className="text-primary -my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-footnote font-semibold">Change</button>
          </div>
        )}
      </div>

      <Divider className="my-4" />

      {result ? (
        <div aria-label="Price breakdown" className="text-sm">
          <ul className="space-y-1.5">
            {result.lineItems.map((li) => (
              <li key={li.label} className="flex justify-between gap-2">
                <span className="text-muted-foreground">{li.label}</span><span className="nums">{money(li.amount)}</span>
              </li>
            ))}
          </ul>
          {/* Subtotal is before discounts, so it sits above them. */}
          <div className="text-muted-foreground mt-3 flex justify-between gap-2"><span>Subtotal</span><span className="nums">{money(result.subtotal)}</span></div>
          {result.adjustments.length > 0 && (
            <ul className="mt-1.5 space-y-1.5">
              {result.adjustments.map((d) => (
                <li key={d.label} className="flex justify-between gap-2 text-emerald-700 dark:text-emerald-400">
                  <span>{d.label}</span><span className="nums">−{money(d.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          {(result.taxLines ?? []).map((t) => (
            <div key={t.name} className="text-muted-foreground mt-1 flex justify-between gap-2">
              <span>{t.name} ({t.ratePct}%)</span><span className="nums">{money(t.amount)}</span>
            </div>
          ))}
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-subhead font-semibold">Total</span>
            <span className="nums text-primary text-title-1 leading-none font-bold tracking-[-0.03em]">{money(result.total)}</span>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">Working out your price…</p>
      )}
      {children}
    </section>
  );
}
