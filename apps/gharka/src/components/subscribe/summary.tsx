import { cn } from "@foundry/ui/cn";
import { type ReactNode, useEffect, useState } from "react";
import { formatAed } from "../../lib/plan-builder";
import type { Quote } from "../../lib/subscribe/public";
import { quoteFn } from "../../lib/subscribe/public.fns";
import { CARD } from "../home/parts";

export type QuoteState = { key: string; quote: Quote | null };
export const quoteKey = (size?: string, days?: number, freq?: string) => (size && days ? `${size}:${days}:${freq ?? ""}` : "");

/** The server's price for the current choices: undefined while it is on the way, null when it cannot be sold. */
export function useQuote(size: string | undefined, days: number | undefined, freq: string | undefined, initial?: QuoteState): Quote | null | undefined {
  const key = quoteKey(size, days, freq);
  const [state, setState] = useState(initial);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    quoteFn({ data: { mealSizeId: size!, days: days!, freq } }).then(
      (quote) => gone || setState({ key, quote }),
      () => gone || setState({ key, quote: null }),
    );
    return () => {
      gone = true;
    };
    // `key` is these three values.
  }, [key]);
  return state?.key === key ? state.quote : undefined;
}

export const totalText = (quote: Quote | null | undefined) => (quote ? formatAed(quote.totalAed) : quote === null ? "Not available" : "Pricing");

export function PlanSummary({ planName, line, rows, quote, art }: { planName: string; line: string; rows: [string, string][]; quote: Quote | null | undefined; art?: ReactNode }) {
  return (
    <aside aria-label="Your plan" className="max-lg:hidden lg:pt-14">
      <div className={cn(CARD, "flex flex-col gap-5 px-6 pb-8 sm:px-8 lg:sticky lg:top-20", art ? "mt-14" : "pt-8")}>
        {art}
        <div className={cn("flex flex-col items-center gap-1 text-center", art && "mt-8")}>
          <p className="type-h2 font-bold">{planName}</p>
          <p className="type-body-s text-muted-foreground">{line}</p>
        </div>
        <dl className="flex flex-col gap-3.5 border-y border-border py-5 type-body-s">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-right type-label font-medium">{v}</dd>
            </div>
          ))}
          {quote && quote.discountAed > 0 ? (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{quote.discountLabel}</dt>
              <dd className="type-label font-medium text-brand">-{formatAed(quote.discountAed)}</dd>
            </div>
          ) : null}
        </dl>
        <div className="flex items-end justify-between gap-4">
          <p className="flex flex-col gap-0.5">
            <span className="type-title font-semibold">Total</span>
            {quote ? <span className="type-caption text-muted-foreground">{formatAed(quote.pricePerDayAed)} a day</span> : null}
          </p>
          <p className="type-price font-bold tracking-tight" aria-live="polite">
            {totalText(quote)}
          </p>
        </div>
      </div>
    </aside>
  );
}
