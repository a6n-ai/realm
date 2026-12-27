import { PlanBadge } from "../../components/catalog/plan-badge";
import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi, Link, redirect, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import emptyPlate from "../../assets/plates/empty.webp";
import summaryPlate from "../../assets/plates/summary-balanced.webp";
import { PLANS } from "../../components/home/content";
import { CARD, PhotoPlate, Pill, Plate, SplitTitle } from "../../components/home/parts";
import { Photo } from "../../components/photo";
import { Finish, FINISH_TITLES, useAccount } from "../../components/subscribe/finish";
import type { Ordered } from "../../components/subscribe/review";
import { StartDate } from "../../components/subscribe/date-picker";
import { PeriodPicker, Section } from "../../components/subscribe/period-picker";
import { MealToggles, PortionPlates } from "../../components/subscribe/meal-picker";
import { PlanBar } from "../../components/subscribe/plan-bar";
import { StepProgress } from "../../components/subscribe/step-progress";
import { useUsableCoins } from "../../components/coins/use-coins";
import { PlanSummary, quoteKey, type SummaryRow, useQuote } from "../../components/subscribe/summary";
import { myUsableCoinsFn } from "../../lib/coins/coins.fns";
import { useCoupon } from "../../components/coupons/use-coupon";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { hourLabel } from "../../lib/clock";
import { countDeliveryDays, type OrderPeriod, rangeHint, resolvePick } from "../../lib/order-periods/period";
import { pickLabel } from "../../lib/orders/meal-pick";
import { formatAed, formatDay, fromIso, lastDelivery, startWindow, toIso } from "../../lib/plan-builder";
import { cutoffHourOn, deliveryDaysLabel } from "../../lib/rules";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";
import { changedPicks, type ChoiceSearch, isCustom, kcalText, type Offer, parseChoices, rulesFor, sizeFor, sizeForPlan, withDefaults } from "../../lib/subscribe/choices";
import { checkCouponFn, saveDraftFn } from "../../lib/subscribe/me.fns";
import type { PeriodPrice } from "../../lib/subscribe/public";
import { offerFn, periodPricesFn, quoteFn } from "../../lib/subscribe/public.fns";
import { barLines } from "../../lib/subscribe/bar";
import { canOpenStep, STEP_NAMES } from "../../lib/subscribe/steps";

const layout = getRouteApi("/_public");
const DESCRIPTION = "Choose your plan, meals and start date. You see the price as you choose.";
const TITLES = ["Choose your plan", "Choose your portion and meals", "Choose your days and start date"];

// Step 4 in the URL covers the account steps: signing in, delivery details and the review.
type Search = ChoiceSearch & { step?: number };

/** A picture set on the plan in the catalogue wins over the bundled plate. */
const pictureOf = (offer: Offer, key: string) => offer.plans.find((p) => p.key === key)?.image ?? undefined;

/** Price per delivery day and saving of each period's card, from the server; empty until it answers. */
function usePeriodPrices(input: { plan: string; portion: string; meals: string; set: string } | null) {
  const key = input ? Object.values(input).join(":") : "";
  const [state, setState] = useState<{ key: string; prices: Record<string, PeriodPrice | null> }>({ key: "", prices: {} });
  useEffect(() => {
    if (!input) return;
    let gone = false;
    periodPricesFn({ data: input }).then(
      (prices) => gone || setState({ key, prices }),
      () => {},
    );
    return () => {
      gone = true;
    };
    // `key` is these values.
  }, [key]);
  // The last prices stay up while the next ones load, so the cards do not blink.
  return state.prices;
}

function PlanStepper() {
  const { appUrl } = layout.useLoaderData();
  const { offer, initial, siteKey } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const c = withDefaults(search, offer);
  const sold = resolvePick(offer.periods, c, offer.rules);
  // Custom dates still being picked: the account steps wait for them.
  const urlStep = Math.min(Math.max(search.step ?? 1, 1), sold ? 4 : 3);
  const account = useAccount(urlStep === 4);
  const step = urlStep === 4 ? account.shown : urlStep;
  // Read once, from the URL as it arrived: the first pick writes the defaults back into it.
  const [swapped] = useState(() => changedPicks(parseChoices(search), offer));
  const size = sizeFor(offer.sizes, c);
  const quote = useQuote(sold ? size?.id : undefined, c, c.meals, initial);
  // The server cannot price what the form offered: the offer is out of date (a size taken off sale, a first day that has closed). Load it again once, so the form moves to what is on sale.
  const [stale, setStale] = useState(false);
  const asked = useRef("");
  const key = quoteKey(size?.id, c, c.meals);
  useEffect(() => {
    if (quote !== null || !sold || asked.current === key) return;
    asked.current = key;
    setStale(true);
    void router.invalidate();
  }, [quote, sold, key, router]);
  // Only where an order can be placed: the payment step, signed in.
  const onReview = step === 6 && account.me?.state === "ok" && quote;
  const coupon = useCoupon(onReview ? key : null, (code) =>
    checkCouponFn({ data: { mealSizeId: size!.id, period: c.period!, set: c.set!, count: c.count!, ...(c.end && { start: c.start, end: c.end }), meals: c.meals!.split(","), code } }),
  );
  // Coins come off after the coupon, so they are worked out on the total the coupon left.
  const afterCoupon = quote && coupon.applied ? { ...quote, totalAed: coupon.applied.totalAed, couponAed: coupon.applied.discountAed, couponCode: coupon.applied.code, earnCoins: coupon.applied.earnCoins, earnAed: coupon.applied.earnAed } : quote;
  const coinSubtotal = onReview && afterCoupon ? afterCoupon.totalAed : null;
  const coins = useUsableCoins(coinSubtotal === null ? null : String(coinSubtotal), () => myUsableCoinsFn({ data: { subtotalAed: coinSubtotal! } }));
  // The coins taken off lower what the order earns: the server worked that out for this subtotal.
  const priced = afterCoupon && coins.usable && coins.on ? { ...afterCoupon, totalAed: Math.round((afterCoupon.totalAed - coins.offAed) * 100) / 100, coinsAed: coins.offAed, earnCoins: coins.usable.earnCoins, earnAed: coins.usable.earnAed } : afterCoupon;

  const cardPrices = usePeriodPrices(step === 3 && c.meals ? { plan: c.plan!, portion: c.portion!, meals: c.meals, set: c.set! } : null);

  const [ordered, setOrdered] = useState<Ordered>(null);
  /** The order is placed and nothing is left to pay here. */
  const finished = ordered === "finished";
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
    if (keep) void saveDraftFn({ data: { plan: c.plan!, portion: c.portion!, meals: c.meals!, period: c.period, set: c.set, count: c.count, ...(c.end && { start: c.start, end: c.end }) } }).catch(() => {});
  }, [keep, c.plan, c.portion, c.meals, c.period, c.set, c.count, c.start, c.end]);

  const picked = offer.periods.find((p) => p.id === c.period);
  if (!size || !picked) {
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
  const { earliest } = startWindow(new Date(offer.now), rules);
  const custom = picked.unit === "custom";
  const start = c.start ? fromIso(c.start) : null;
  const days = sold?.days ?? countDeliveryDays(c.start, c.end ?? c.start, rules);
  const last = start && (sold || c.end) && days ? lastDelivery(start, days, rules) : null;
  const hint = sold ? null : rangeHint(picked.days, days);
  const planSizes = offer.sizes.filter((s) => s.planKey === c.plan);
  const planKeys = [...new Set(offer.sizes.map((s) => s.planKey))];
  // More plans than fit one phone screen at full size get smaller pictures, so there is less to scroll.
  const many = planKeys.length > 4;
  const written = PLANS.find((p) => p.id === c.plan);
  const uploaded = pictureOf(offer, c.plan ?? "");
  const art = uploaded ?? (written?.id === "balanced" ? summaryPlate : (written?.plate ?? emptyPlate));
  const labels = new Map(size.times.map((t) => [t.key, t.label]));
  const mealNames = pickLabel(labels, c.meals!);
  const line = `${mealNames}, ${size.sizeName} portion`;
  // Once the order is saved its dates are fixed, and leaving the payment step would start a second order.
  const changeDate = ordered ? undefined : step === 3 ? `Tap the calendar to change your ${custom ? "dates" : "start date"}` : (
    <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => go(3)}>
      Change your {custom ? "dates" : "start date"}
    </button>
  );
  const rows: SummaryRow[] = [
    ["Plan length", hint ?? `${days} delivery days, ${deliveryDaysLabel(rules)}`],
    ["First delivery", start ? formatDay(start) : "Not picked", changeDate],
    ["Last delivery", last ? formatDay(last) : "Not picked", changeDate],
    ["Delivery", "Across the UAE"],
  ];

  const choosing = step <= 3;
  // Payment goes back to the delivery details. Delivery goes back to the dates: a signed-in customer has nothing to do on Account.
  const back = () => {
    if (step === 6) return account.setEditing(true);
    if (step > 1) return go(choosing ? step - 1 : 3);
    void navigate({ to: "/" });
  };
  const canOpen = (n: number) => canOpenStep(n, { step, ordered: ordered !== null, priced: Boolean(sold) && quote !== null, signedIn: account.me?.state === "ok", hasDetails: !account.needsDetails });
  const openStep = (n: number) => {
    account.setEditing(n === 5);
    if (n <= 3 || urlStep !== 4) go(Math.min(n, 4));
  };
  const next = (extra: string) => (
    <Button size="lg" className={cn("h-12 rounded-full", extra)} disabled={(step === 3 && !sold) || quote === null} onClick={() => go(step === 3 ? 4 : step + 1)}>
      {step === 3 && hint ? hint : "Continue"}
    </Button>
  );

  const bar = barLines({
    step,
    planName: size.planName,
    sizeName: size.sizeName,
    mealNames: c.meals!.split(",").map((k) => labels.get(k) ?? k),
    dayAed: sold || !custom ? size.priceAed : (cardPrices[picked.id]?.perDayAed ?? size.priceAed),
    sold: Boolean(sold),
    days,
    length: hint ?? `${days} delivery days, ${deliveryDaysLabel(rules)}`,
    first: start ? formatDay(start) : null,
    quote: priced,
  });

  return (
    <main
      data-page="public-plan"
      className={cn("mx-auto grid w-full gap-3 px-5 pt-2 max-lg:flex max-lg:flex-1 max-lg:flex-col sm:gap-10 sm:px-8 sm:pt-6 lg:pb-24", finished ? "max-w-3xl" : "max-w-[90rem] lg:grid-cols-[minmax(0,1fr)_25rem] xl:px-20", step === 6 && "max-lg:pb-[calc(var(--pay-bar,8rem)+0.75rem)]")}
    >
      <div className="flex min-w-0 flex-col gap-5 sm:gap-7">
        <div className={cn("flex flex-col gap-2.5 max-sm:sr-only", finished && "sr-only")}>
          <SplitTitle as="h1" inline lead="Build" rest="your plan" className="type-h1" />
          <p className="type-body text-muted-foreground max-sm:hidden">{DESCRIPTION}</p>
        </div>
        {(swapped || stale) && (
          <p role="status" className="type-body-s text-muted-foreground">
            {swapped ? "Some choices in this link are not available now. Please check your choices." : "Some choices are not sold now. We changed them. Please check your choices."}
          </p>
        )}
        <StepProgress step={finished ? step + 1 : step} names={STEP_NAMES} canOpen={canOpen} onOpen={openStep} />

        <div key={step} className={cn(CARD, "flex flex-col gap-3 p-3 transition-opacity duration-200 sm:gap-8 sm:p-10 motion-reduce:transition-none starting:opacity-0")}>
          <h2 ref={heading} tabIndex={-1} className={cn("type-h2 font-bold outline-none max-sm:type-h3", (choosing || (step === 6 && account.me)) && "max-sm:sr-only", finished && "sr-only")}>
            {choosing ? TITLES[step - 1] : finished ? "Order placed" : account.me ? FINISH_TITLES[step as 4 | 5 | 6] : "One moment"}
          </h2>

          {step === 1 && (
            <div role="radiogroup" aria-label="Plan" className={cn("grid grid-cols-2 gap-3 sm:gap-4", many && "max-sm:gap-2")}>
              {planKeys.map((key) => {
                const sizes = offer.sizes.filter((x) => x.planKey === key);
                const written = PLANS.find((p) => p.id === key);
                const here = sizeForPlan(offer.sizes, c, key);
                const kcal = kcalText(here);
                const on = c.plan === key;
                const picture = pictureOf(offer, key);
                const pictureClass = cn(many ? "size-16" : "size-28", "transition-[scale] duration-300 ease-(--ease-soft) motion-reduce:transition-none sm:size-32", on && "scale-105");
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-carry-option={on ? "" : undefined}
                    onClick={() => pick({ plan: key })}
                    className={cn(
                      "flex flex-col items-center justify-center gap-1.5 rounded-[1.25rem] border p-3 text-center transition-[background-color,border-color,color,scale] duration-300 ease-(--ease-soft) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-60",
                      many ? "max-sm:gap-0.5 max-sm:p-2" : "min-h-52",
                      on ? "border-ink bg-ink text-cream" : "border-border bg-card hover:border-ink/40",
                    )}
                  >
                    {picture ? <PhotoPlate fill src={picture} className={pictureClass} /> : <Photo src={written?.small ?? emptyPlate} alt="" width={120} height={120} className={pictureClass} />}
                    <span className="type-title font-semibold">{sizes[0].planName}</span>
                    <PlanBadge plan={offer.plans.find((x) => x.key === key) ?? { tagLabel: null, tagColor: null }} />
                    {kcal ? <span className={cn("type-caption", on ? "text-on-dark-soft" : "text-muted-foreground")}>{kcal} kcal a day</span> : null}
                    <span className={cn("type-label font-medium", on ? "text-cream" : "text-foreground")}>{here ? `${formatAed(here.priceAed)} a day` : null}</span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <>
              <Section title="How big should each meal be?">
                <PortionPlates
                  value={c.portion!}
                  tile={written?.tile ?? (uploaded ? undefined : emptyPlate)}
                  picture={uploaded}
                  options={planSizes.map((s) => ({ id: s.tier, label: s.sizeName, scale: s.scale, kcal: kcalText(sizeFor(offer.sizes, { ...c, portion: s.tier })) ?? "" }))}
                  onChange={(portion) => pick({ portion })}
                />
                {size.description && <p className="type-caption text-muted-foreground text-center max-sm:hidden">{size.description}</p>}
              </Section>
              <Section title="Which meals do you want each day?" tight>
                <MealToggles times={size.times} rule={size.rule} value={c.meals!} onChange={(meals) => pick({ meals })} />
              </Section>
            </>
          )}

          {step === 3 && (
            <>
              <PeriodPicker
                periods={offer.periods}
                value={{ period: c.period!, set: c.set!, count: c.count! }}
                // Custom dates start empty: the customer picks both days.
                onChange={(terms) => pick(terms.period !== c.period && isCustom(offer.periods, terms.period) ? { ...terms, start: undefined, end: undefined } : terms)}
                pricePerDay={(p: OrderPeriod) => (p.id === c.period && quote ? quote.totalAed / days : (cardPrices[p.id]?.perDayAed ?? null))}
                savePct={(p: OrderPeriod) => (p.id === c.period && quote ? quote.discountPct : cardPrices[p.id]?.savePct)}
              />
              <Section title={custom ? "Choose your first and last day" : "Choose your start date"}>
                <StartDate value={c.start} end={c.end} range={custom} days={days} rules={rules} earliest={earliest} fits={(from, to) => Boolean(resolvePick(offer.periods, { ...c, start: from, end: to }, offer.rules))} onPick={(start, end) => pick({ start, end })} />
                <p className="type-body-s text-muted-foreground">
                  We deliver {deliveryDaysLabel(rules)}. Order by {hourLabel(cutoffHourOn(toIso(earliest), rules))} the day before your first delivery.
                </p>
              </Section>
            </>
          )}

          {!choosing && <Finish account={account} siteKey={siteKey} homeUrl={new URL("/home", appUrl).href} mealSizeId={size?.id} c={c} order={{ name: size.planName, line: line, rows }} quote={priced} coins={coins} coupon={coupon} onPickDate={() => go(3)} onBack={back} onOrdered={setOrdered} />}

          <div className={cn("flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card pt-5 max-lg:hidden lg:sticky lg:bottom-0 lg:pb-4", ordered && "lg:hidden")}>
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

      {finished ? null : <PlanSummary
        planName={size.planName}
        line={line}
        rows={rows}
        quote={priced}
        waiting={!sold}
        art={
          <div data-carry-summary className="self-center">
            {/* shortcut: Figma has a summary photo for Balanced only; the other plans reuse their card plate. */}
            {uploaded ? <PhotoPlate eager src={uploaded} className="-mt-14 w-55" /> : <Plate eager src={art} className="-mt-14 w-55" />}
          </div>
        }
      />}

      {/* The payment step brings its own bar, with the ways to pay in it. */}
      {step === 6 ? null : <PlanBar key={step} lines={bar} quote={priced} onBack={back} next={choosing ? next("px-6") : undefined} />}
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
    const initial = size && resolvePick(offer.periods, c, offer.rules)
      ? { key: quoteKey(size.id, c, c.meals), quote: await quoteFn({ data: { mealSizeId: size.id, period: c.period!, set: c.set!, count: c.count!, ...(c.end && { start: c.start, end: c.end }), meals: c.meals!.split(",") } }) }
      : undefined;
    return { ...urls, offer, initial, siteKey: config.siteKey };
  },
  staleTime: 10_000,
  head: ({ loaderData }) =>
    loaderData ? pageHead({ title: "Build your plan - Gharka", description: DESCRIPTION, path: "/plan", publicUrl: loaderData.publicUrl }) : {},
  component: PlanStepper,
});
