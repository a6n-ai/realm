import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import summaryPlate from "../../assets/plates/summary-balanced.webp";
import { PLANS } from "../../components/home/content";
import { CARD, DateTile, Pill, Plate, SplitTitle } from "../../components/home/parts";
import { Finish, FINISH_TITLES, useAccount } from "../../components/subscribe/finish";
import { StepProgress } from "../../components/subscribe/step-progress";
import { PlanSummary, quoteKey, totalText, useQuote } from "../../components/subscribe/summary";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { hourLabel } from "../../lib/clock";
import { addDays, DURATIONS, formatAed, formatDay, fromIso, isDeliveryDay, lastDelivery, MEAL_OPTIONS, PORTIONS, startWindow, TIER_OF, toIso } from "../../lib/plan-builder";
import { cutoffHourOn, deliveryDaysLabel } from "../../lib/rules";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";
import { type ChoiceSearch, mealsText, type Offer, parseChoices, rulesFor, sizeFor, withDefaults } from "../../lib/subscribe/choices";
import { offerFn, quoteFn } from "../../lib/subscribe/public.fns";
import { STEP_NAMES } from "../../lib/subscribe/steps";

const layout = getRouteApi("/_public");
const DESCRIPTION = "Pick your plan, meals and start date. The price updates as you go.";
const TITLES = ["Choose your plan", "Choose your meals", "Choose your schedule"];

// Step 4 in the URL covers the account steps: signing in, delivery details and the review.
type Search = ChoiceSearch & { step?: number };

function Group({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="type-title font-semibold">{title}</span>
        {aside && <span className="type-body-s text-muted-foreground">{aside}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

function PlanStepper() {
  const { appUrl } = layout.useLoaderData();
  const { offer, initial, siteKey } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const urlStep = Math.min(Math.max(search.step ?? 1, 1), 4);
  const account = useAccount(urlStep === 4);
  const step = urlStep === 4 ? account.shown : urlStep;
  const c = withDefaults(search, offer);
  const size = sizeFor(offer.sizes, c);
  const quote = useQuote(size?.id, c.days, c.freq, initial);
  const [moreDates, setMoreDates] = useState(false);

  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  if (!size) {
    return (
      <main data-page="public-plan" className="mx-auto flex w-full max-w-xl flex-col gap-4 px-5 py-16">
        <SplitTitle as="h1" inline lead="Build" rest="your plan" />
        <p className="type-body text-muted-foreground">Plans are not open yet.</p>
        <Link to="/menu" className={cn(buttonVariants({ size: "lg" }), "h-12 self-start rounded-full px-6.5")}>
          See the menu
        </Link>
      </main>
    );
  }

  // A pick replaces the history entry, so Back goes to the previous step rather than the previous tap.
  const pick = (patch: ChoiceSearch) => void navigate({ search: { ...withDefaults({ ...c, ...patch }, offer), step: urlStep }, replace: true, resetScroll: false });
  const go = (next: number) => void navigate({ search: { ...c, step: next } });

  const rules = rulesFor(offer, c.freq);
  const { today, earliest } = startWindow(new Date(offer.now), rules);
  const start = fromIso(c.start!);
  const days = c.days!;
  const dates = Array.from({ length: moreDates ? 14 : 7 }, (_, i) => addDays(today, i));
  const planSizes = offer.sizes.filter((s) => s.planKey === c.plan);
  const planKeys = [...new Set(offer.sizes.map((s) => s.planKey))];
  const written = PLANS.find((p) => p.id === c.plan);
  const line = `${mealsText(c.meals!)}, ${PORTIONS.find((p) => p.id === c.portion)!.label} portion`;
  const rows: [string, string][] = [
    ["Duration", `${days} days, ${deliveryDaysLabel(rules)}`],
    ["First delivery", formatDay(start)],
    ["Last delivery", formatDay(lastDelivery(start, days, rules))],
    ["Delivery", "Across the UAE"],
  ];

  const choosing = step <= 3;
  const next = (extra: string) => (
    <Button size="lg" className={cn("h-12 rounded-full", extra)} onClick={() => go(step === 3 ? 4 : step + 1)}>
      Continue
    </Button>
  );

  return (
    <main
      data-page="public-plan"
      className={cn("mx-auto grid w-full max-w-[90rem] gap-6 px-5 pt-3 sm:gap-10 sm:px-8 sm:pt-6 lg:grid-cols-[minmax(0,1fr)_25rem] lg:pb-24 xl:px-20", choosing ? "pb-28" : "pb-12")}
    >
      <div className="flex min-w-0 flex-col gap-5 sm:gap-7">
        <div className="flex flex-col gap-2.5">
          <SplitTitle as="h1" inline lead="Build" rest="your plan" />
          <p className="type-body text-muted-foreground max-sm:hidden">{DESCRIPTION}</p>
        </div>
        <StepProgress step={step} names={STEP_NAMES} />

        {!choosing && (
          <div className="flex items-center justify-between gap-4 rounded-[1.25rem] border border-border bg-card px-4 py-3 lg:hidden">
            <p className="flex flex-col">
              <span className="type-label font-semibold">{size.planName}</span>
              <span className="type-caption text-muted-foreground">
                {days} days from {formatDay(start)}
              </span>
            </p>
            <p className="type-h3 font-semibold">{totalText(quote)}</p>
          </div>
        )}

        <div key={step} className={cn(CARD, "flex flex-col gap-6 p-4 transition-opacity duration-200 sm:gap-8 sm:p-10 motion-reduce:transition-none starting:opacity-0")}>
          <h2 ref={heading} tabIndex={-1} className="type-h2 font-bold outline-none max-sm:type-h3">
            {choosing ? TITLES[step - 1] : account.me ? FINISH_TITLES[step as 4 | 5 | 6] : "One moment"}
          </h2>

          {step === 1 && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {planKeys.map((key) => {
                const sizes = offer.sizes.filter((s) => s.planKey === key);
                const tile = PLANS.find((p) => p.id === key)?.tile;
                return (
                  <button
                    key={key}
                    type="button"
                    data-carry-option={c.plan === key ? "" : undefined}
                    aria-pressed={c.plan === key}
                    onClick={() => pick({ plan: key })}
                    className={cn(
                      "flex min-h-21 flex-col items-start gap-2 rounded-[1.25rem] bg-card p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:flex-row sm:items-center sm:gap-3.5 sm:py-3.5 sm:pr-4.5",
                      c.plan === key ? "border-2 border-ink" : "border border-border hover:border-ink/40",
                    )}
                  >
                    {tile ? <img src={tile} alt="" width={56} height={56} className="size-12 shrink-0 sm:size-14" /> : null}
                    <span className="flex flex-col gap-0.5">
                      <span className="type-title font-semibold">{sizes[0].planName}</span>
                      <span className="type-caption text-muted-foreground">From {formatAed(Math.min(...sizes.map((s) => s.priceAed)))} a day</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <>
              <Group title="Portion">
                <div className="flex flex-wrap gap-2 sm:gap-3">
                  {PORTIONS.map((p) => (
                    <Pill key={p.id} selected={c.portion === p.id} disabled={!planSizes.some((s) => s.tier === TIER_OF[p.id])} onClick={() => pick({ portion: p.id })}>
                      {p.label}, {p.kcal} kcal
                    </Pill>
                  ))}
                </div>
              </Group>
              <Group title="Meals per day">
                <div className="flex flex-wrap gap-2 sm:gap-3">
                  {MEAL_OPTIONS.map((m) => (
                    <Pill key={m.id} selected={c.meals === m.id} disabled={!sizeFor(offer.sizes, { ...c, meals: m.id })} onClick={() => pick({ meals: m.id })}>
                      {mealsText(m.id)}
                    </Pill>
                  ))}
                </div>
              </Group>
            </>
          )}

          {step === 3 && (
            <>
              {offer.frequencies.length > 0 && (
                <Group title="Delivery days">
                  <div className="flex flex-wrap gap-2 sm:gap-3">
                    {offer.frequencies.map((f) => (
                      <Pill key={f.id} selected={c.freq === f.id} onClick={() => pick({ freq: f.id })}>
                        {f.name}
                      </Pill>
                    ))}
                  </div>
                </Group>
              )}
              <Group title="Duration">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {offer.durations.map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={days === d}
                      onClick={() => pick({ days: d })}
                      className={cn(
                        "flex h-20 flex-col justify-between rounded-[1.25rem] border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-24 sm:p-5",
                        days === d ? "border-ink bg-ink text-cream" : "border-border bg-card hover:border-ink/40",
                      )}
                    >
                      <span className="type-h3 font-semibold">{d} days</span>
                      <span className={cn("type-caption", days === d ? "text-on-dark-soft" : "text-muted-foreground")}>{DURATIONS.find((x) => x.days === d)?.note}</span>
                    </button>
                  ))}
                </div>
              </Group>
              <Group title="First delivery" aside={`Earliest start for new orders: ${formatDay(earliest)}`}>
                {/* A phone scrolls the dates sideways instead of stacking them. */}
                <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 [&>*]:shrink-0 sm:mx-0 sm:flex-wrap sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0">
                  {dates.map((d) => (
                    <DateTile key={toIso(d)} date={d} selected={toIso(d) === c.start} disabled={d < earliest || !isDeliveryDay(d, rules)} onClick={() => pick({ start: toIso(d) })} />
                  ))}
                  {!moreDates && (
                    <Pill onClick={() => setMoreDates(true)}>More dates</Pill>
                  )}
                </div>
                <p className="type-body-s text-muted-foreground">
                  Delivered {deliveryDaysLabel(rules)}. Order by {hourLabel(cutoffHourOn(toIso(earliest), rules))} the evening before your first delivery.
                </p>
              </Group>
            </>
          )}

          {!choosing && <Finish account={account} siteKey={siteKey} homeUrl={new URL("/home", appUrl).href} c={c} onPickDate={() => go(3)} />}

          <div className={cn("flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5", choosing && "max-lg:hidden")}>
            {step > 1 ? (
              <Button variant="outline" size="lg" className="h-12 rounded-full px-6.5" onClick={() => go(choosing ? step - 1 : 3)}>
                Back
              </Button>
            ) : (
              <span />
            )}
            {choosing ? next("px-8") : null}
          </div>
        </div>
      </div>

      <PlanSummary
        planName={size.planName}
        line={line}
        rows={rows}
        quote={quote}
        art={
          written ? (
            <div data-carry-summary className="self-center">
              {/* shortcut: Figma has a summary photo for Balanced only; the other plans reuse their card plate. */}
              <Plate eager src={written.id === "balanced" ? summaryPlate : written.plate} className="-mt-14 w-55" />
            </div>
          ) : undefined
        }
      />

      {/* Phones and tablets while choosing, where the summary card is far below the choices. */}
      {choosing && (
        <div className="fixed inset-x-0 bottom-0 z-10 flex h-20 items-center justify-between gap-3 border-t border-border bg-card px-4 pb-[env(safe-area-inset-bottom)] shadow-card lg:hidden">
          <p className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate type-caption text-muted-foreground">
              {size.planName}, {days} days
            </span>
            <span className="type-h3 font-semibold">{totalText(quote)}</span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {step > 1 && (
              <Button variant="outline" size="lg" className="h-12 rounded-full px-5" onClick={() => go(step - 1)}>
                Back
              </Button>
            )}
            {next("px-6")}
          </div>
        </div>
      )}
    </main>
  );
}

export const Route = createFileRoute("/_public/plan")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const step = Number(search.step);
    return { ...parseChoices(search), ...(Number.isInteger(step) && step > 1 && step <= 4 ? { step } : {}) };
  },
  // The first price is rendered on the server; later picks ask for their own, so a tap never waits on a navigation.
  loader: async ({ location }) => {
    const [urls, offer, config] = await Promise.all([getSiteUrls(), offerFn(), getSignUpConfigFn()]);
    const c = withDefaults(parseChoices(location.search as Record<string, unknown>), offer as Offer);
    const size = sizeFor(offer.sizes, c);
    const initial = size ? { key: quoteKey(size.id, c.days, c.freq), quote: await quoteFn({ data: { mealSizeId: size.id, days: c.days!, freq: c.freq } }) } : undefined;
    return { ...urls, offer, initial, siteKey: config.siteKey };
  },
  staleTime: 30_000,
  head: ({ loaderData }) =>
    loaderData ? pageHead({ title: "Build your plan - Gharka", description: DESCRIPTION, path: "/plan", publicUrl: loaderData.publicUrl }) : {},
  component: PlanStepper,
});
