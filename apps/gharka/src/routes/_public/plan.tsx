import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import summaryPlate from "../../assets/plates/summary-balanced.webp";
import { PLANS, type PlanId } from "../../components/home/content";
import { CARD, DateTile, Pill, Plate, SplitTitle } from "../../components/home/parts";
import {
  addDays,
  dayPrice,
  DURATIONS,
  formatAed,
  formatDay,
  isDeliveryDay,
  lastDelivery,
  MEAL_OPTIONS,
  type MealsId,
  offeredPlans,
  PORTIONS,
  type PortionId,
  startWindow,
  toIso,
} from "../../lib/plan-builder";
import { pageHead } from "../../lib/site";
import { publicPlansFn, publicRulesFn } from "../../lib/kitchen/public.fns";
import { hourLabel } from "../../lib/clock";
import { cutoffHourOn, deliveryDaysLabel } from "../../lib/rules";
import { getSiteUrls } from "../../lib/site.fns";

const layout = getRouteApi("/_public");
const DESCRIPTION = "Five quick choices, about a minute. You pay on the next page.";

function Step({ n, title, aside, children }: { n: number; title: string; aside?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4 border-b border-border pb-8 last:border-0 last:pb-0 sm:gap-5">
      <legend className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 sm:mb-5">
        <span aria-hidden className="grid size-6.5 place-items-center rounded-full bg-tint type-caption text-brand">{n}</span>
        <span className="type-title font-semibold">{title}</span>
        {aside && <span className="type-body-s text-muted-foreground">{aside}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

function PlanBuilder() {
  const { appUrl } = layout.useLoaderData();
  const { now, planKeys, prices, rules } = Route.useLoaderData();
  const offered = offeredPlans(PLANS, planKeys);
  const { today, earliest } = startWindow(new Date(now), rules);

  // A plan card on the home page arrives with its plan chosen.
  // shortcut: ?plan= only sets the start; a later pick does not rewrite the URL, so a refresh returns to the card's plan.
  const [picked, setPlan] = useState<PlanId>(Route.useSearch().plan ?? "balanced");
  // A link to a retired plan lands on the first one still offered.
  const chosen = offered.find((p) => p.id === picked) ?? offered[0];
  const plan = chosen.id;
  const [portion, setPortion] = useState<PortionId>("medium");
  const [meals, setMeals] = useState<MealsId>("full");
  const [days, setDays] = useState<number>(26);
  const [start, setStart] = useState(earliest);
  const [moreDates, setMoreDates] = useState(false);

  const perDay = dayPrice(prices[plan], portion, meals);
  const total = perDay * days;
  const last = lastDelivery(start, days, rules);
  const dates = Array.from({ length: moreDates ? 14 : 7 }, (_, i) => addDays(today, i));

  // shortcut: Ghar Ka has no NutriBot store yet, so checkout hands the choices to sign-up.
  const checkout = new URL("/signup", appUrl);
  for (const [k, v] of Object.entries({ plan, portion, meals, days: String(days), start: toIso(start) })) checkout.searchParams.set(k, v);

  return (
    <main data-page="public-plan" className="mx-auto grid w-full max-w-[90rem] gap-10 px-5 pt-6 pb-36 sm:px-8 lg:grid-cols-[minmax(0,1fr)_25rem] lg:pb-24 xl:px-20">
      <div className="flex flex-col gap-7">
        <div className="flex flex-col gap-2.5">
          <SplitTitle as="h1" inline lead="Build" rest="your plan" />
          <p className="type-body text-muted-foreground">{DESCRIPTION}</p>
        </div>
        <div className={cn(CARD, "flex flex-col gap-8 p-5 sm:p-10")}>
          <Step n={1} title="Plan">
            <div className="grid gap-4 sm:grid-cols-2">
              {offered.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-carry-option={plan === p.id ? "" : undefined}
                  aria-pressed={plan === p.id}
                  onClick={() => setPlan(p.id)}
                  className={cn(
                    "flex items-center gap-3.5 rounded-[1.25rem] bg-card py-3.5 pr-4.5 pl-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    plan === p.id ? "border-2 border-ink" : "border border-border hover:border-ink/40",
                  )}
                >
                  <img src={p.tile} alt="" className="size-14 shrink-0" />
                  <span className="flex flex-col gap-0.5">
                    <span className="type-title font-semibold">{p.name}</span>
                    <span className="type-caption text-muted-foreground">From {formatAed(prices[p.id].S)}/day</span>
                  </span>
                </button>
              ))}
            </div>
          </Step>
          <Step n={2} title="Portion">
            <div className="flex flex-wrap gap-3">
              {PORTIONS.map((p) => (
                <Pill key={p.id} selected={portion === p.id} onClick={() => setPortion(p.id)}>
                  {p.label} · {p.kcal} kcal
                </Pill>
              ))}
            </div>
          </Step>
          <Step n={3} title="Meals per day">
            <div className="flex flex-wrap gap-3">
              {MEAL_OPTIONS.map((m) => (
                <Pill key={m.id} selected={meals === m.id} onClick={() => setMeals(m.id)}>
                  {m.label}
                </Pill>
              ))}
            </div>
          </Step>
          <Step n={4} title="Duration">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {DURATIONS.map((d) => {
                const on = days === d.days;
                return (
                  <button
                    key={d.days}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setDays(d.days)}
                    className={cn(
                      "flex h-32 flex-col justify-between rounded-[1.25rem] border p-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      on ? "border-ink bg-ink text-cream" : "border-border bg-card hover:border-ink/40",
                    )}
                  >
                    <span className="flex flex-col gap-1">
                      <span className="type-h3 font-semibold">{d.days} days</span>
                      <span className={cn("type-caption", on ? "text-on-dark-soft" : "text-muted-foreground")}>{d.days > 3 ? `${d.note}, ${deliveryDaysLabel(rules)}` : d.note}</span>
                    </span>
                    <span className="type-title font-semibold">{formatAed(perDay * d.days)}</span>
                  </button>
                );
              })}
            </div>
          </Step>
          <Step n={5} title="First delivery" aside={`Earliest start for new orders: ${formatDay(earliest)}`}>
            <div className="grid grid-cols-4 items-center gap-3 max-sm:[&>button]:w-full sm:flex sm:flex-wrap">
              {dates.map((d) => (
                <DateTile key={toIso(d)} date={d} selected={toIso(d) === toIso(start)} disabled={d < earliest || !isDeliveryDay(d, rules)} onClick={() => setStart(d)} />
              ))}
              {!moreDates && (
                <div className="max-sm:col-span-4 max-sm:*:w-full">
                  <Pill onClick={() => setMoreDates(true)}>More dates</Pill>
                </div>
              )}
            </div>
            <p className="type-body-s text-muted-foreground">
              Delivered {deliveryDaysLabel(rules)}. Last delivery {formatDay(last)}. Order by {hourLabel(cutoffHourOn(toIso(earliest), rules))} the evening before your first delivery.
            </p>
          </Step>
        </div>
      </div>

      <aside aria-label="Your plan" className="lg:pt-14">
        <div className={cn(CARD, "mt-14 flex flex-col gap-5 px-6 pb-8 sm:px-8 lg:sticky lg:top-20")}>
          {/* shortcut: Figma has a summary photo for Balanced only; the other plans reuse their card plate. */}
          <div data-carry-summary className="self-center">
            <Plate eager src={plan === "balanced" ? summaryPlate : chosen.plate} className="-mt-14 w-55" />
          </div>
          <div className="mt-8 flex flex-col items-center gap-1 text-center">
            <p className="type-h2 font-bold">{chosen.name}</p>
            <p className="type-body-s text-muted-foreground">
              {MEAL_OPTIONS.find((m) => m.id === meals)?.short} · {PORTIONS.find((p) => p.id === portion)?.label} portion
            </p>
          </div>
          <dl className="flex flex-col gap-3.5 border-y border-border py-5 type-body-s">
            {[
              ["Duration", `${days} days, ${deliveryDaysLabel(rules)}`],
              ["First delivery", formatDay(start)],
              ["Last delivery", formatDay(last)],
              ["Delivery", "Across the UAE"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="type-label font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex items-end justify-between gap-4">
            <p className="flex flex-col gap-0.5">
              <span className="type-title font-semibold">Total</span>
              <span className="type-caption text-muted-foreground">{formatAed(perDay)} a day</span>
            </p>
            <p className="type-price font-bold tracking-tight" aria-live="polite">
              {formatAed(total)}
            </p>
          </div>
          <a href={checkout.href} className={cn(buttonVariants({ size: "lg" }), "h-12 w-full rounded-full")}>
            Continue to checkout
          </a>
          <div className="flex flex-col gap-2.5 rounded-[1.25rem] bg-tint p-5">
            <p className="type-overline font-semibold text-muted-foreground">What happens next</p>
            <ol className="flex flex-col gap-2.5 type-body-s">
              {["Choose your dishes, or skip and choose later", "Add your delivery address", "Pay securely by card"].map((s, i) => (
                <li key={s} className="flex gap-3">
                  <span>{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </aside>

      {/* Figma "Sticky total bar": mobile and tablet only, where the summary card is far below the choices. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex h-21 items-center justify-between gap-4 border-t border-border bg-card px-5 pb-[env(safe-area-inset-bottom)] shadow-card lg:hidden">
        <p className="flex flex-col gap-0.5">
          <span className="type-caption text-muted-foreground">
            {chosen.name} · {days} days
          </span>
          <span className="type-h3 font-semibold">{formatAed(total)}</span>
        </p>
        <a href={checkout.href} className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6.5")}>
          Continue
        </a>
      </div>
    </main>
  );
}

export const Route = createFileRoute("/_public/plan")({
  validateSearch: (search: Record<string, unknown>): { plan?: PlanId } => ({ plan: PLANS.find((p) => p.id === search.plan)?.id }),
  // "now" is read in the loader so the server render and the hydrated page agree on the dates.
  loader: async () => {
    const [urls, rows, rules] = await Promise.all([getSiteUrls(), publicPlansFn(), publicRulesFn()]);
    // Prices come from the kitchen; the static list only covers a plan the kitchen has not imported.
    const prices = Object.fromEntries(
      PLANS.map((p) => [p.id, rows.find((r) => r.key === p.id)?.priceAed ?? { S: p.prices[0], M: p.prices[1], L: p.prices[2] }]),
    ) as Record<PlanId, Record<"S" | "M" | "L", number>>;
    return { ...urls, now: Date.now(), planKeys: rows.map((r) => r.key), prices, rules };
  },
  head: ({ loaderData }) =>
    loaderData ? pageHead({ title: "Build your plan - Gharka", description: DESCRIPTION, path: "/plan", publicUrl: loaderData.publicUrl }) : {},
  component: PlanBuilder,
});
