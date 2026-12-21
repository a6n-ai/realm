import { cn } from "@foundry/ui/cn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PeriodPick } from "../../lib/order-periods/period";
import { formatAed } from "../../lib/plan-builder";
import type { Quote } from "../../lib/subscribe/public";
import { vatText } from "../../lib/vat";
import { quoteFn } from "../../lib/subscribe/public.fns";
import { CARD } from "../home/parts";

/** The server's quote with what the coupon and the coins take off it, as the review step shows. */
export type PricedQuote = Quote & { coinsAed?: number; couponAed?: number; couponCode?: string };
export type QuoteState = { key: string; quote: Quote | null };
export const quoteKey = (size?: string, { period, set, count, start, end }: Partial<PeriodPick> = {}, meals?: string) => (size && period && set && count && meals ? `${size}:${period}:${set}:${count}:${meals}${end ? `:${start}:${end}` : ""}` : "");

/** The server's price for the current choices: undefined while it is on the way, null when it cannot be sold. */
export function useQuote(size: string | undefined, pick: Partial<PeriodPick>, meals: string | undefined, initial?: QuoteState, ask: typeof quoteFn = quoteFn): Quote | null | undefined {
  const key = quoteKey(size, pick, meals);
  const [state, setState] = useState(initial);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const { period, set, count, start, end } = pick;
    // Only custom dates have an end, and only they are priced by the dates.
    ask({ data: { mealSizeId: size!, period: period!, set: set!, count: count!, ...(end && { start, end }), meals: meals!.split(",") } }).then(
      (quote) => gone || setState({ key, quote }),
      () => gone || setState({ key, quote: null }),
    );
    return () => {
      gone = true;
    };
    // `key` is these values.
  }, [key]);
  return state?.key === key ? state.quote : undefined;
}

/** Counts from what is shown to the new total, so a pick that adds or drops a meal visibly moves the price. */
function useTween(target: number | null) {
  const [shown, setShown] = useState(target ?? 0);
  const from = useRef(shown);
  useEffect(() => {
    if (target === null) return;
    if (target === from.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = target;
      setShown(target);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 550);
      const eased = 1 - (1 - p) ** 4;
      from.current = p === 1 ? target : start + (target - start) * eased;
      setShown(from.current);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/** The total, animated. The price a screen reader hears is the final one, not every frame. */
export function AnimatedTotal({ quote }: { quote: Quote | null | undefined }) {
  const last = useRef<number | null>(null);
  if (quote) last.current = quote.totalAed;
  const target = quote === null ? null : quote ? quote.totalAed : last.current;
  const shown = useTween(target);
  if (target === null) return <>{totalText(quote)}</>;
  const cents = Math.round(target * 100) % 100 !== 0;
  return (
    <>
      <span aria-hidden className="tabular-nums">
        {formatAed(cents ? Math.round(shown * 100) / 100 : Math.round(shown))}
      </span>
      <span className="sr-only" aria-live="polite">
        {quote ? formatAed(target) : "Updating"}
      </span>
    </>
  );
}

export const totalText = (quote: Quote | null | undefined) => (quote ? formatAed(quote.totalAed) : quote === null ? "Not available" : "Loading");

export type SummaryRow = [label: string, value: string, note?: ReactNode];

/** `waiting`: the dates are not all picked, so there is no total yet. */
export function PlanSummary({ planName, line, rows, quote, art, waiting }: { planName: string; line: string; rows: SummaryRow[]; quote: PricedQuote | null | undefined; art?: ReactNode; waiting?: boolean }) {
  return (
    <aside aria-label="Your plan" className="max-lg:hidden lg:pt-10">
      <div className={cn(CARD, "flex flex-col gap-4 px-6 pb-6 sm:px-8 lg:sticky lg:top-4", art ? "mt-14" : "pt-8")}>
        {art}
        <div className={cn("flex flex-col items-center gap-1 text-center", art && "mt-4")}>
          <p className="type-h2 font-bold">{planName}</p>
          <p className="type-body-s text-muted-foreground">{line}</p>
        </div>
        <dl className="flex flex-col gap-2.5 border-y border-border py-4 type-body-s">
          {rows.map(([k, v, note]) => (
            <div key={k} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 flex-1 text-right type-label font-medium">{v}</dd>
              {note ? <dd className="basis-full type-caption text-brand">{note}</dd> : null}
            </div>
          ))}
          {quote && quote.discountAed > 0 ? (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{quote.discountLabel}</dt>
              <dd className="type-label font-medium text-brand">-{formatAed(quote.discountAed)}</dd>
            </div>
          ) : null}
          {quote?.couponAed ? (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Coupon {quote.couponCode}</dt>
              <dd className="type-label font-medium text-brand">-{formatAed(quote.couponAed)}</dd>
            </div>
          ) : null}
          {quote?.coinsAed ? (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Coins</dt>
              <dd className="type-label font-medium text-brand">-{formatAed(quote.coinsAed)}</dd>
            </div>
          ) : null}
        </dl>
        <div className="flex items-end justify-between gap-4">
          <p className="flex flex-col gap-0.5">
            <span className="type-title font-semibold">Total</span>
            {quote ? <span className="type-caption text-muted-foreground">{formatAed(quote.pricePerDayAed)} a day</span> : null}
          </p>
          <p className="type-price font-bold tracking-tight">
            {waiting ? "—" : <AnimatedTotal quote={quote} />}
          </p>
        </div>
        {quote?.vatBps ? <p className="-mt-2 text-right type-caption text-muted-foreground">{vatText(quote.totalAed, quote.vatBps)}</p> : null}
      </div>
    </aside>
  );
}
