import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi, Link, redirect } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import summaryPlate from "../../assets/plates/summary-balanced.webp";
import { PLANS } from "../../components/home/content";
import { CARD, Pill, Plate, SplitTitle } from "../../components/home/parts";
import { Photo } from "../../components/photo";
import { Finish, FINISH_TITLES, useAccount } from "../../components/subscribe/finish";
import { DatePicker } from "../../components/subscribe/date-picker";
import { MealToggles, PortionPlates } from "../../components/subscribe/meal-picker";
import { Input } from "@foundry/ui/input";
import { StepProgress } from "../../components/subscribe/step-progress";
import { useUsableCoins } from "../../components/coins/use-coins";
import { AnimatedTotal, PlanSummary, quoteKey, type SummaryRow, useQuote } from "../../components/subscribe/summary";
import { myUsableCoinsFn } from "../../lib/coins/coins.fns";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { hourLabel } from "../../lib/clock";
import { daySetLabel, lengthLabel, resolvePick, setKey } from "../../lib/order-periods/period";
import { pickLabel } from "../../lib/orders/meal-pick";
import { addDays, formatAed, formatDay, fromIso, isDeliveryDay, lastDelivery, startWindow, toIso } from "../../lib/plan-builder";
import { cutoffHourOn, deliveryDaysLabel } from "../../lib/rules";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";
import { defaultSize } from "../../lib/portion-sizes/pick";
import { allMeals, changedPicks, type ChoiceSearch, kcalText, type Offer, parseChoices, rulesFor, sizeFor, withDefaults } from "../../lib/subscribe/choices";
import { saveDraftFn } from "../../lib/subscribe/me.fns";
import { offerFn, quoteFn } from "../../lib/subscribe/public.fns";
import { vatText } from "../../lib/vat";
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

/** A picture set on the plan in the catalogue wins over the bundled plate. */
const pictureOf = (offer: Offer, key: string) => offer.plans.find((p) => p.key === key)?.image ?? undefined;

/** The plan's default size with every meal, from the catalogue; the written blurb only while the catalogue has no calories. */
function planKcal(sizes: Offer["sizes"], blurb: string | undefined) {
  const size = defaultSize(sizes)!;
  const [kcalMin, kcalMax] = size.kcal[allMeals(size)] ?? [0, 0];
  return kcalText({ kcalMin, kcalMax }) ?? blurb?.match(/([\d,]+) kcal a day/)?.[1] ?? "";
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
  // Read once, from the URL as it arrived: the first pick writes the defaults back into it.
  const [swapped] = useState(() => changedPicks(parseChoices(search), offer));
  const size = sizeFor(offer.sizes, c);
  const sold = resolvePick(offer.periods, c);
  const quote = useQuote(size?.id, c, c.meals, initial);
  // Only where an order can be placed: the review step, with cash on delivery on.
  const coinSubtotal = step === 6 && account.me?.state === "ok" && quote ? quote.totalAed : null;
  const coins = useUsableCoins(coinSubtotal === null ? null : String(coinSubtotal), () => myUsableCoinsFn({ data: { subtotalAed: coinSubtotal! } }));
  const priced = quote && coins.offAed ? { ...quote, totalAed: Math.round((quote.totalAed - coins.offAed) * 100) / 100, coinsAed: coins.offAed } : quote;

  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  // Kept so staff can follow up a checkout that never became an order; a failed save must not touch this one.
  const keep = urlStep === 4 && account.me?.state === "ok" && Boolean(size);
  useEffect(() => {
    if (keep) void saveDraftFn({ data: { plan: c.plan!, portion: c.portion!, meals: c.meals!, period: c.period, set: c.set, count: c.count } }).catch(() => {});
  }, [keep, c.plan, c.portion, c.meals, c.period, c.set, c.count]);

  if (!size || !sold) {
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

  const rules = rulesFor(offer, c.set);
  const { today, earliest } = startWindow(new Date(offer.now), rules);
  const start = fromIso(c.start!);
  const { days, period } = sold;
  const openDays = Array.from({ length: 60 }, (_, i) => addDays(earliest, i)).filter((d) => isDeliveryDay(d, rules));
  // A date typed into the date field may be a day we do not deliver: take the next one that we do.
  const nextOpen = (iso: string) => toIso(openDays.find((d) => toIso(d) >= iso) ?? openDays[0]);
  const planSizes = offer.sizes.filter((s) => s.planKey === c.plan);
  const planKeys = [...new Set(offer.sizes.map((s) => s.planKey))];
  const written = PLANS.find((p) => p.id === c.plan);
  const art = pictureOf(offer, c.plan ?? "") ?? (written?.id === "balanced" ? summaryPlate : written?.plate);
  const mealNames = pickLabel(new Map(size.times.map((t) => [t.key, t.label])), c.meals!);
  const line = `${mealNames}, ${size.sizeName} portion`;
  const changeDate = step === 3 ? "Change your date above, in Schedule" : (
    <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => go(3)}>
      Change your date in Schedule
    </button>
  );
  const rows: SummaryRow[] = [
    ["Duration", `${days} days, ${deliveryDaysLabel(rules)}`],
    ["First delivery", formatDay(start), changeDate],
    ["Last delivery", formatDay(lastDelivery(start, days, rules)), changeDate],
    ["Delivery", "Across the UAE"],
  ];

  const choosing = step <= 3;
  const back = () => (step > 1 ? go(choosing ? step - 1 : 3) : void navigate({ to: "/" }));
  const next = (extra: string) => (
    <Button size="lg" className={cn("h-12 rounded-full", extra)} onClick={() => go(step === 3 ? 4 : step + 1)}>
      Continue
    </Button>
  );

  return (
    <main
      data-page="public-plan"
      className={cn("mx-auto grid w-full max-w-[90rem] gap-6 px-5 pt-3 sm:gap-10 sm:px-8 sm:pt-6 lg:grid-cols-[minmax(0,1fr)_25rem] lg:pb-24 xl:px-20", "pb-32")}
    >
      <div className="flex min-w-0 flex-col gap-5 sm:gap-7">
        <div className="flex flex-col gap-2.5">
          <SplitTitle as="h1" inline lead="Build" rest="your plan" />
          <p className="type-body text-muted-foreground max-sm:hidden">{DESCRIPTION}</p>
        </div>
        {swapped && (
          <p role="status" className="type-body-s text-muted-foreground">
            Some choices in this link are no longer on sale. Check your picks.
          </p>
        )}
        <StepProgress step={step} names={STEP_NAMES} />

        <div key={step} className={cn(CARD, "flex flex-col gap-5 p-4 transition-opacity duration-200 sm:gap-8 sm:p-10 motion-reduce:transition-none starting:opacity-0")}>
          <h2 ref={heading} tabIndex={-1} className={cn("type-h2 font-bold outline-none max-sm:type-h3", choosing && "max-sm:sr-only")}>
            {choosing ? TITLES[step - 1] : account.me ? FINISH_TITLES[step as 4 | 5 | 6] : "One moment"}
          </h2>

          {step === 1 && (
            <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-3 sm:gap-4">
              {planKeys.map((key) => {
                const sizes = offer.sizes.filter((x) => x.planKey === key);
                const written = PLANS.find((p) => p.id === key);
                const on = c.plan === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-carry-option={on ? "" : undefined}
                    onClick={() => pick({ plan: key })}
                    className={cn(
                      "flex min-h-52 flex-col items-center justify-center gap-1.5 rounded-[1.25rem] border p-3 text-center transition-[background-color,border-color,color,scale] duration-300 ease-(--ease-soft) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-60",
                      on ? "border-ink bg-ink text-cream" : "border-border bg-card hover:border-ink/40",
                    )}
                  >
                    {pictureOf(offer, key) ?? written?.small ? <Photo src={pictureOf(offer, key) ?? written?.small} alt="" width={120} height={120} className={cn("size-28 transition-[scale] duration-300 ease-(--ease-soft) motion-reduce:transition-none sm:size-32", on && "scale-105")} /> : null}
                    <span className="type-title font-semibold">{sizes[0].planName}</span>
                    <span className={cn("type-caption", on ? "text-on-dark-soft" : "text-muted-foreground")}>{planKcal(sizes, written?.blurb)} kcal a day</span>
                    <span className={cn("type-label font-medium", on ? "text-cream" : "text-foreground")}>From {formatAed(Math.min(...sizes.flatMap((x) => Object.values(x.prices))))} a day</span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <>
              <Group title="How big a plate?">
                <PortionPlates
                  value={c.portion!}
                  tile={written?.tile ?? pictureOf(offer, c.plan!)}
                  options={planSizes.map((s) => ({ id: s.tier, label: s.sizeName, scale: s.scale, kcal: kcalText(sizeFor(offer.sizes, { ...c, portion: s.tier })) ?? "" }))}
                  onChange={(portion) => pick({ portion })}
                />
                {size.description && <p className="type-caption text-muted-foreground text-center">{size.description}</p>}
              </Group>
              <Group title="How much of your day?">
                <MealToggles times={size.times} value={c.meals!} onChange={(meals) => pick({ meals })} />
              </Group>
            </>
          )}

          {step === 3 && (
            <>
              <Group title="How long?">
                <div className="flex flex-wrap gap-2 sm:gap-3">
                  {offer.periods.map((p) => (
                    <Pill key={p.id} selected={c.period === p.id} onClick={() => pick({ period: p.id })}>
                      {p.label}, {lengthLabel(p)}
                    </Pill>
                  ))}
                </div>
              </Group>
              <Group title="Which days?">
                <div className="flex flex-wrap gap-2 sm:gap-3">
                  {period.daySets.map((s) => (
                    <Pill key={setKey(s)} selected={c.set === setKey(s)} onClick={() => pick({ set: setKey(s) })}>
                      {daySetLabel(s)}
                    </Pill>
                  ))}
                </div>
              </Group>
              {period.maxCount > 1 && (
                <Group title="How many?" aside={`${days} delivery days`}>
                  <Input type="number" inputMode="numeric" min={1} max={period.maxCount} value={sold.count} onFocus={(e) => e.currentTarget.select()} onChange={(e) => pick({ count: Number(e.target.value) })} className="h-12 w-28" aria-label="How many" />
                </Group>
              )}
              <Group title="First delivery">
                <DatePicker days={openDays} today={today} value={c.start} min={toIso(earliest)} isOpenIso={(iso) => isDeliveryDay(fromIso(iso), rules)} toIso={toIso} onPick={(start) => pick({ start: nextOpen(start) })} />
                <p className="type-body-s text-muted-foreground">
                  Delivered {deliveryDaysLabel(rules)}. Order by {hourLabel(cutoffHourOn(toIso(earliest), rules))} the evening before your first delivery.
                </p>
              </Group>
            </>
          )}

          {!choosing && <Finish account={account} siteKey={siteKey} homeUrl={new URL("/home", appUrl).href} mealSizeId={size?.id} c={c} quote={priced} coins={coins} onPickDate={() => go(3)} />}

          <div className={"flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card pt-5 max-lg:hidden lg:sticky lg:bottom-0 lg:pb-4"}>
            {step > 1 ? (
              <Button variant="outline" size="lg" className="h-12 rounded-full px-6.5" onClick={back}>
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
        quote={priced}
        art={
          art ? (
            <div data-carry-summary className="self-center">
              {/* shortcut: Figma has a summary photo for Balanced only; the other plans reuse their card plate. */}
              <Plate eager src={art} className="-mt-14 w-55" />
            </div>
          ) : undefined
        }
      />

      {/* Phones and tablets, where the summary card is far below: what you chose, the price and the way on stay in view. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-2 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-card lg:hidden">
        <p className="truncate type-caption text-muted-foreground">
          <span className="font-semibold text-foreground">{size.planName}</span>, {size.sizeName}, {c.meals!.split(",").length} meals a day, {days} days from {formatDay(start)}
        </p>
        <div className="flex items-center justify-between gap-3">
          <span className="type-h3 font-semibold">
            <AnimatedTotal quote={priced} />
            {priced?.vatBps ? <span className="block type-caption font-normal text-muted-foreground">{vatText(priced.totalAed, priced.vatBps)}</span> : null}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="lg" className="h-12 rounded-full px-4" onClick={back}>
              Back
            </Button>
            {choosing && next("px-6")}
          </div>
        </div>
      </div>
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
    const [urls, offer, config, shell] = await Promise.all([getSiteUrls(), offerFn(), getSignUpConfigFn(), getShell().catch(() => null)]);
    // Staff do not subscribe: their sign-in is shared with the app host, so send them to their own screens.
    if (shell?.organization) throw redirect({ href: new URL("/staff", urls.appUrl).href });
    const c = withDefaults(parseChoices(location.search as Record<string, unknown>), offer as Offer);
    const size = sizeFor(offer.sizes, c);
    const initial = size && resolvePick(offer.periods, c)
      ? { key: quoteKey(size.id, c, c.meals), quote: await quoteFn({ data: { mealSizeId: size.id, period: c.period!, set: c.set!, count: c.count!, meals: c.meals!.split(",") } }) }
      : undefined;
    return { ...urls, offer, initial, siteKey: config.siteKey };
  },
  staleTime: 30_000,
  head: ({ loaderData }) =>
    loaderData ? pageHead({ title: "Build your plan - Gharka", description: DESCRIPTION, path: "/plan", publicUrl: loaderData.publicUrl }) : {},
  component: PlanStepper,
});
