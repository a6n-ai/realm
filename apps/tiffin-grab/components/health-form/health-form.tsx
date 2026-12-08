"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { gtagEvent } from "@foundry/google-analytics/client";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Truck } from "lucide-react";
import { useAppCurrency, useFormatMoney } from "@/components/app-currency";
import { HealthBrandLink } from "@/components/brand-logo";
import { BottomBar, Button, buttonClass, Notice, Reason, Sheet, Skeleton } from "@/components/kit";
import { Checkout } from "@/components/checkout/checkout";
import { ModeSwitch } from "@/components/customer/shell/mode-switch";
import { DeliveryCheck } from "@/components/wizard/delivery-check";
import { IdentityGate } from "@/components/wizard/identity-gate";
import { ModeNotOpen } from "@/components/wizard/mode-not-open";
import { selectablePlans } from "@/components/wizard/plan-filter";
import { CHECKOUT_STEPS, Progress } from "@/components/wizard/progress";
import { SubscribeChrome } from "@/components/wizard/subscribe-chrome";
import type { HealthStep } from "@/lib/health-form/meal-form";
import { unitCount } from "@/lib/orders/ordering";
import type { WizardSelections } from "@/lib/wizard/selections";
import { wizardSession } from "@/lib/wizard/session";
import { trackAddToCart } from "@/lib/wizard/track-add-to-cart";
import { HealthSummary } from "./health-summary";
import { StepTitle } from "./look";
import { StepSchedule, StepStart } from "./step-delivery";
import { StepDishes } from "./step-dishes";
import { Receipt } from "./receipt";
import { StepMeals } from "./step-meals";
import { useHealthForm, type HealthFormProps } from "./use-health-form";

const HEADING: Record<HealthStep, { title: string; sub?: string }> = { meals: { title: "Fill your fridge", sub: "how many meals a week?" }, schedule: { title: "Punch your plan", sub: "how long, and which days?" }, start: { title: "When do you start?" }, dishes: { title: "Pick your first week." } };
// What the button under each screen leads to.
const NEXT: Record<HealthStep, string> = { meals: "Meals", schedule: "Schedule", start: "Start", dishes: "Dishes" };
// The Indian form's bar: the dish screen is part of Start.
const LABEL: Record<HealthStep, string> = { meals: "Meals", schedule: "Schedule", start: "Start", dishes: "Start" };

/** A mode with no plan says so, and never lists the other mode's plans. Checked before the hooks run. */
export function HealthForm(p: HealthFormProps) {
  if (!selectablePlans(p.catalog).length) {
    return (
      <ModeNotOpen title="No Health plans are open right now">
        <Link href="/subscribe?mode=tiffin" className={buttonClass({ variant: "outline" })}>See Indian plans</Link>
      </ModeNotOpen>
    );
  }
  return <HealthBuilder {...p} />;
}

function HealthBuilder(p: HealthFormProps) {
  const f = useHealthForm(p);
  const money = useFormatMoney();
  const router = useRouter();
  const currency = useAppCurrency();
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [cart, setCart] = useState<WizardSelections | null>(null);
  const reduce = useReducedMotion();
  const [seen, setSeen] = useState(f.step);
  const [sign, setSign] = useState(1);
  if (seen !== f.step) {
    setSeen(f.step);
    setSign(f.step > seen ? 1 : -1);
  }
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) window.scrollTo({ top: 0 });
    mounted.current = true;
  }, [f.step]);

  const current = f.steps[f.step]!;
  const running = current === "meals" || current === "schedule";
  const labels = [...new Set(f.steps.map((x) => LABEL[x]))];
  const slide = reduce ? 0 : 24;
  const spring = reduce ? { duration: 0.15 } : { type: "spring" as const, visualDuration: 0.25, bounce: 0 };
  const names = Object.fromEntries(p.weeks.flatMap((w) => w.dishes.map((d) => [d.publicId, d.name])));
  const brand = <HealthBrandLink href={p.closeHref} />;

  const deploy = (sel: WizardSelections = f.s) => {
    wizardSession.saveHandoff({ selections: sel, origin: p.origin, planSteps: labels, codes: p.quote?.codes.length ? p.quote.codes : (p.promoCodes ?? []), coins: p.quote?.coins });
    wizardSession.saveDishNames(names);
    trackAddToCart({ planKey: sel.planKey, mealKey: p.catalog.mealSizes.find((m) => m.publicId === sel.mealSizeId)?.key, total: f.result?.total ?? null, currency });
    if (p.checkout || p.signIn) {
      if (!p.checkout) gtagEvent("begin_checkout", { ...(f.result ? { value: f.result.total, currency } : {}), signed_in: false });
      setCart(sel);
      window.scrollTo({ top: 0 });
      return;
    }
    router.push("/checkout", { transitionTypes: ["nav-forward"] });
  };
  const skipDishes = () => {
    const rest = { ...f.s };
    delete rest.dishPicks;
    f.clearPicks();
    deploy(rest);
  };

  if (cart && p.checkout) {
    return (
      <div className="order-flow">
        <Checkout
          {...p.checkout}
          closeHref={p.closeHref}
          handoff={{
            selections: cart,
            origin: p.origin,
            planSteps: labels,
            quoteCodes: p.quote?.codes,
            quoteCoins: p.quote?.coins,
            onEditPlan: () => { setCart(null); window.scrollTo({ top: 0 }); },
          }}
        />
      </div>
    );
  }
  if (cart && p.signIn) {
    return (
      <div className="order-flow pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-6">
        <SubscribeChrome closeHref={p.closeHref} onBack={() => setCart(null)} stepTag="Your details" brand={brand} />
        <Progress steps={CHECKOUT_STEPS} current={1} planNames={labels} />
        <div className="mb-6"><HealthSummary catalog={p.catalog} s={cart} result={f.result} names={names} mealsPerWeek={f.mealsPerWeek} /></div>
        <IdentityGate
          googleClientId={p.signIn.googleClientId}
          oauthError={p.signIn.oauthError}
          defaultReferralCode={p.signIn.referralCode}
          next="/checkout"
          onBack={() => setCart(null)}
          intro={{ title: "Save your plan.", body: "Enter your email and we'll send a 6-digit code. New here? That creates your account." }}
        />
      </div>
    );
  }

  const ahead = f.steps[f.step + 1];
  // The price comes from the server quote only; without one the line counts meals.
  const planLine = f.isTrial ? `${unitCount(f.s.trialDays ?? 0, "meal")} in your trial` : `${unitCount(f.mealsPerWeek, "meal")} a week`;
  const line = f.result ? `${unitCount(f.result.tiffinCount, "meal")} · ${money(f.result.total)}` : planLine;

  return (
    <div className="order-flow pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-6">
      <SubscribeChrome
        closeHref={p.closeHref}
        onBack={f.goBack}
        stepTag={LABEL[current]}
        brand={brand}
        trailing={p.modes.length > 1 ? <ModeSwitch mode={p.rules.template} options={p.modes} ask={f.touched} onPick={() => wizardSession.clearDraft()} hrefFor={(next) => `${window.location.pathname}?mode=${next}`} /> : undefined}
      />
      <Progress steps={CHECKOUT_STEPS} current={0} planParts={labels.length} planAt={labels.indexOf(LABEL[current])} planNames={labels} />

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-8">
      <div className="min-w-0">
      {f.step === 0 ? (
        <div className="mb-6 flex flex-col gap-3">
          <DeliveryCheck />
          {p.intro}
        </div>
      ) : (
        <div className="mb-6 empty:hidden"><DeliveryCheck onlyWhenChecked /></div>
      )}
      <AnimatePresence mode="popLayout" initial={false} custom={sign}>
        <m.div
          key={f.step}
          custom={sign}
          initial={{ opacity: 0, x: slide * sign }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -slide * sign }}
          transition={spring}
          className="text-(--hg-ink) dark:text-foreground"
        >
          <StepTitle title={HEADING[current].title} sub={current === "meals" && f.isTrial ? "how many trial meals?" : HEADING[current].sub} />
          {current === "meals" && <StepMeals f={f} p={p} />}
          {current === "schedule" && <StepSchedule f={f} p={p} />}
          {current === "start" && <StepStart f={f} p={p} />}
          {current === "dishes" && <StepDishes offered={f.offered} picks={f.s.dishPicks ?? []} onPick={f.setPick} onSkip={skipDishes} />}
        </m.div>
      </AnimatePresence>

      <div className="mt-6 flex flex-col gap-2 text-(--hg-ink) dark:text-foreground">
        {f.s.mealSizeId === "" ? (
          <Reason>Pick a meal size to see your price.</Reason>
        ) : f.priceState.error ? (
          <Notice tone="error">
            <span className="flex flex-wrap items-center gap-2">
              We could not load the price.
              <Button variant="quiet" onClick={f.retryPrice}>Retry</Button>
            </span>
          </Notice>
        ) : f.priceState.loading ? (
          <Skeleton className={running ? "h-36 w-full rounded-3xl lg:hidden" : "h-6 w-40"} />
        ) : running ? (
          // From lg up the side card carries the price.
          <Receipt result={f.result} plan={planLine} className="lg:hidden" />
        ) : f.result ? (
          <button type="button" onClick={() => setInvoiceOpen(true)} className="w-fit text-footnote font-semibold text-primary underline-offset-4 hover:underline lg:hidden">Price details</button>
        ) : null}
      </div>

      {p.freeDelivery ? (
        <ul className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-footnote text-muted-foreground" aria-label="Why customers stay">
          <li className="flex items-center gap-1"><Truck aria-hidden className="size-3.5" />Free delivery</li>
        </ul>
      ) : null}
      </div>

      <aside aria-label="Plan summary" className="hidden lg:sticky lg:top-24 lg:block">
        <div aria-hidden className="mb-2 h-1 rounded-full bg-(--health-lime)" />
        <HealthSummary catalog={p.catalog} s={f.s} result={f.result} names={names} mealsPerWeek={f.mealsPerWeek} loading={f.priceState.loading} />
      </aside>
      </div>

      <Sheet bottom open={invoiceOpen && f.result != null} onClose={() => setInvoiceOpen(false)} title="Price summary">
        {f.result && <div className="pb-3"><HealthSummary catalog={p.catalog} s={f.s} result={f.result} names={names} mealsPerWeek={f.mealsPerWeek} /></div>}
      </Sheet>

      <BottomBar note={f.reason ?? undefined} className="sm:sticky sm:mt-6 sm:px-0">
        <Button variant="quiet" size="lg" className="min-h-14 w-24 shrink-0 border-foreground/20 !bg-card" onClick={f.goBack}>Back</Button>
        <Button
          variant="primary"
          size="lg"
          className="min-h-14 flex-1 flex-col gap-0 leading-tight"
          disabled={f.reason !== null}
          onClick={ahead ? f.goNext : () => deploy()}
          aria-label={ahead ? NEXT[ahead] : "Continue to checkout"}
          aria-describedby="health-next-line"
        >
          <span className="font-bold">{ahead ? NEXT[ahead] : "Continue to checkout"}</span>
          <span id="health-next-line" className="text-footnote font-medium tabular-nums">{line}</span>
        </Button>
      </BottomBar>
    </div>
  );
}
