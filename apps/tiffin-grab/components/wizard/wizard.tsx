/* eslint-disable */
"use client";
import { useAppCurrency, useFormatMoney } from "@/components/app-currency";

import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Link from "@/lib/web/link";
import { ModeNotOpen } from "./mode-not-open";
import type { PlanType } from "@/db/schema/enums";
import { useRouter } from "@/lib/web/navigation";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Invoice } from "./invoice";
import { formatDateOnly } from "@/lib/format/datetime";
import { PlanSummary } from "./plan-summary";
import { dietPlans, type ClientCatalogSnapshot } from "@/lib/catalog/types";
import { dietStyles, mealStylesFor } from "@/lib/catalog/meal-styles";
import type { PricingResult } from "@/lib/pricing";
import { useReprice } from "@/lib/wizard/use-reprice";
import { useBounceAfterPaid } from "@/lib/wizard/paid-flag";
import { BottomBar, Button, Sheet, buttonClass } from "@/components/kit";
import { AddonsPanel } from "./addons-panel";
import { trialSendDays } from "@/lib/trial/schedule";
import { firstBlockedStep, initialSelections, mealNote, planTotalNote, nextBlockedReason, offeredAddons, pickedAddons, mealAllowedDays, selectionIsTrial, servesWeekends, reconcileSelections, type WizardOrigin, type WizardSelections } from "@/lib/wizard/selections";
import { wizardSession } from "@/lib/wizard/session";
import { trackAddToCart } from "@/lib/wizard/track-add-to-cart";
import { StepBaseline } from "./steps/step-baseline";
import { StepBundle } from "./steps/step-bundle";
import { StepSchedule } from "./steps/step-schedule";
import { StepDuration } from "./steps/step-duration";
import { BestDeal } from "./best-deal";
import { SubscribeChrome } from "./subscribe-chrome";
import { CHECKOUT_STEPS, Progress } from "./progress";
import { anySameIsoWeek } from "./same-iso-week";
import type { CurrentPlanSummary } from "./current-plan-hint";
import type { RenewalWindow } from "@/lib/deliveries/customer-deliveries.service.d1";
import { Checkout } from "@/components/checkout/checkout";
import { gtagEvent } from "@foundry/google-analytics/client";
import type { CheckoutProps } from "@/lib/checkout/load-props.types";
import { IdentityGate } from "./identity-gate";
import { PauseCircle, Star, Truck } from "lucide-react";
import { DeliveryCheck } from "./delivery-check";
import { ModeSwitch } from "@/components/customer/shell/mode-switch";

// Three pages over four step checks (selections.ts; checkout routes back by them): page 0 holds steps 0 and 1.
const pageOf = (n: number) => (n <= 1 ? 0 : n >= 3 ? 3 : 2);

const MODES: Record<PlanType, { name: string; other: PlanType }> = {
  tiffin: { name: "Indian", other: "healthy" },
  healthy: { name: "Health", other: "tiffin" },
};

/** Checked before PlanWizard's hooks run. */
export function Wizard(props: ComponentProps<typeof PlanWizard>) {
  const mode = props.initialPlanType;
  if (mode && !props.catalog.plans.some((p) => p.planType === mode)) {
    const { name, other } = MODES[mode];
    return (
      <ModeNotOpen title={`No ${name} plans are open right now`}>
        <Link href={`/subscribe?mode=${other}`} className={buttonClass({ variant: "outline" })}>See {MODES[other].name} plans</Link>
      </ModeNotOpen>
    );
  }
  return <PlanWizard {...props} />;
}

function PlanWizard({
  catalog: fullCatalog,
  initialPlanType,
  closeHref,
  existingStartDates = [],
  currentPlan = null,
  origin = "subscribe",
  initial = initialSelections,
  initialStyle = null,
  minStartDate = null,
  lastTiffin = null,
  renewalWindows,
  exitHref,
  trial = null,
  holidayDates = [],
  holidayNames,
  popular = {},
  quote = null,
  promoCodes = [],
  checkout,
  signIn,
  trust = null,
  intro,
  modes = [],
  sections = [],
  onSection,
}: {
  /** Weekly sections on sale; picking one leaves the wizard through `onSection`. */
  sections?: string[];
  onSection?: (dietPlanKey: string, style: string) => void;
  /** ?mode= or the tg_mode cookie. */
  initialPlanType?: PlanType;
  /** With two, the top bar gets the Health toggle. */
  modes?: { mode: PlanType; label: string }[];
  intro?: ReactNode;
  trust?: { rating: number; reviews: number; freeDelivery: boolean } | null;
  /** "Continue to checkout" asks who it's for first. */
  signIn?: { googleClientId: string | null; oauthError: string | null; referralCode: string };
  /** Present: Delivery and Payment open in place. */
  checkout?: CheckoutProps;
  /** Staff estimate link: replaces a saved cart. */
  /** `partial`: the link named a plan and size only, so there is no estimate for the visitor's choices to differ from. */
  quote?: { picks: WizardSelections; codes: string[]; coins?: number; partial?: boolean } | null;
  /** Promo link codes with no quoted plan. */
  promoCodes?: string[];
  catalog: ClientCatalogSnapshot;
  closeHref: string;
  existingStartDates?: string[];
  currentPlan?: CurrentPlanSummary | null;
  origin?: WizardOrigin;
  initial?: WizardSelections;
  /** ?style=bowls: opens on that style, in the first diet that has it. */
  initialStyle?: string | null;
  /** Because of overlap with a live plan. */
  minStartDate?: string | null;
  lastTiffin?: string | null;
  /** Beats `minStartDate`/`lastTiffin`. */
  renewalWindows?: Record<string, RenewalWindow>;
  exitHref?: string;
  /** The start date cannot be one. */
  holidayDates?: string[];
  /** Date to holiday name, for the calendar and the plan preview. */
  holidayNames?: Record<string, string>;
  popular?: Record<string, string[]>;
  /** Trial sizes skip Schedule. */
  trial?: { maxDays: number; weekdays: string[] } | null;
}) {
  const catalog = useMemo(
    () => ({ ...fullCatalog, plans: dietPlans(fullCatalog.plans).filter((p) => !initialPlanType || p.planType === initialPlanType) }),
    [fullCatalog, initialPlanType],
  );
  const currency = useAppCurrency();
  const money = useFormatMoney();
  const router = useRouter();
  const bouncing = useBounceAfterPaid();
  // A quote opens on the first step still needing the customer.
  const [step, setStepState] = useState(() => (quote ? pageOf(firstBlockedStep(catalog, reconcileSelections(catalog, quote.picks)) ?? 3) : 0));
  const setStep = (n: number | ((s: number) => number)) =>
    setStepState((s) => {
      const next = typeof n === "function" ? n(s) : n;
      wizardSession.saveStep(next);
      return next;
    });
  const [selections, setSelections] = useState<WizardSelections>(() => {
    const s = reconcileSelections(catalog, initial);
    // Preselect the first plan so sizes and prices show at once.
    const styled = initialStyle ? catalog.plans.find((p) => mealStylesFor(catalog, p.key, trial != null).some((x) => x.key === initialStyle)) : undefined;
    const first = s.planKey == null ? styled ?? catalog.plans[0] : undefined;
    return first ? reconcileSelections(catalog, { ...s, planKey: first.key, mealSlots: first.offeredSlots ?? [] }) : s;
  });
  const pickedCategory = catalog.plans.find((p) => p.key === selections.planKey)?.foodCategory;
  const pickedWindow = renewalWindows && pickedCategory ? renewalWindows[pickedCategory] ?? { earliestStart: null, lastTiffin: null } : null;
  const startBound = pickedWindow ? pickedWindow.earliestStart : minStartDate;
  const lastRunning = pickedWindow ? pickedWindow.lastTiffin : lastTiffin;
  const [result, setResult] = useState<PricingResult | null>(null);
  // What the mode toggle asks before clearing; defaults and quotes don't count.
  const [touched, setTouched] = useState(false);
  const touch = () => setTouched(true);
  // Checkout re-tries these signed in and says why one drops.
  const [newOnlyCodes, setNewOnlyCodes] = useState<string[]>([]);
  const prevStep = useRef(step);
  const direction = step >= prevStep.current ? "forward" : "back";
  useEffect(() => {
    if (prevStep.current !== step) window.scrollTo({ top: 0 });
    prevStep.current = step;
  }, [step]);

  // "Edit plan" from checkout returns here.
  useEffect(() => {
    try {
      // A quote beats a cart saved earlier in this tab.
      if (quote) return;
      if (wizardSession.origin() !== origin) return;
      const saved = wizardSession.selections();
      if (!saved) return;
      if (saved.planKey != null && !catalog.plans.some((p) => p.key === saved.planKey)) return;
      let savedStep = pageOf(wizardSession.step() || 0);
      const restored = reconcileSelections(catalog, { ...initial, ...saved });
      // The catalog dropped a saved field.
      const blockedAt = firstBlockedStep(catalog, restored);
      if (blockedAt != null && pageOf(blockedAt) < savedStep) savedStep = pageOf(blockedAt);
      /* eslint-disable react-hooks/set-state-in-effect */
      setSelections(restored);
      setTouched(true);
      if (trial != null && catalog.mealSizes.some((m) => m.publicId === saved.mealSizeId && m.trial) && savedStep === 2) savedStep = 3;
      if (savedStep === 0 || savedStep === 2 || savedStep === 3) {
        prevStep.current = savedStep;
        setStepState(savedStep);
      }
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch { /* Unreadable saved plan: start fresh. */ }
    // Mount-only restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch: Partial<WizardSelections>) => setSelections((s) => ({ ...s, ...patch }));
  // For controls outside the step body's capture handlers.
  const setByCustomer = (patch: Partial<WizardSelections>) => { touch(); set(patch); };

  useReprice(
    () => {
      // Without a frequency pricing throws "Invalid frequency" (500).
      const trialPick = trial != null && selectionIsTrial(catalog, selections);
      if (!selections.mealSizeId || (trialPick ? selections.trialDays == null || !selections.startDate : !selections.frequencyKey)) return null;
      return [selections, undefined, selections.planKey ?? undefined];
    },
    {
      onSkip: () => { setTimeout(() => setResult(null), 0); },
      onResult: (r) => {
        setResult("error" in r ? null : r.pricing);
        setNewOnlyCodes("error" in r ? [] : r.appliedCoupons.filter((c) => c.newCustomersOnly).map((c) => c.code));
      },
      onError: () => setResult(null),
    },
    [selections, trial, catalog],
  );

  const blocked = step === 0 ? nextBlockedReason(0, catalog, selections) ?? nextBlockedReason(1, catalog, selections) : nextBlockedReason(step, catalog, selections);
  const pickedNote = selections.mealSizeId ? mealNote(catalog, selections) : undefined;
  const canNext = blocked === null;

  const [atCheckout, setAtCheckout] = useState(false);
  // A failed Google round trip lands on /subscribe?error=...
  const [atGate, setAtGate] = useState(() => !!signIn?.oauthError);

  const deploy = () => {
    const linkCodes = quote?.codes.length ? quote.codes : promoCodes;
    // So checkout can say why a first-order code drops for a returning account.
    wizardSession.saveHandoff({ selections, origin, planSteps: [...stepLabels], codes: signIn ? [...new Set([...linkCodes, ...newOnlyCodes])] : linkCodes, coins: quote?.coins });
    trackAddToCart({ planKey: selections.planKey, mealKey: catalog.mealSizes.find((m) => m.publicId === selections.mealSizeId)?.key, total: result?.total ?? null, currency });
    if (checkout) {
      setAtCheckout(true);
      window.scrollTo({ top: 0 });
      return;
    }
    if (signIn) {
      gtagEvent("begin_checkout", { ...(result ? { value: result.total, currency } : {}), signed_in: false });
      setAtGate(true);
      window.scrollTo({ top: 0 });
      return;
    }
    router.push("/checkout", { transitionTypes: ["nav-forward"] });
  };

  const sameWeekConflict =
    selections.startDate !== "" && anySameIsoWeek(selections.startDate, existingStartDates);

  const trialSelected = trial != null && selectionIsTrial(catalog, selections);
  const stepLabels = trialSelected ? (["Meals", "Start"] as const) : (["Meals", "Schedule", "Start"] as const);
  const stylesFor = (diet: string | null) => dietStyles(fullCatalog, diet, trial != null, sections);
  // Any diet with a choice of styles, so the heading holds still when the diet changes.
  const pickTitle = catalog.plans.some((p) => stylesFor(p.key).length > 1) ? "Pick your meal." : "Pick your tiffin.";
  const questions = trialSelected
    ? ([pickTitle, "When should the trial start?"] as const)
    : ([pickTitle, "Set your schedule.", "When do you start?"] as const);
  const progressIndex = step === 0 ? 0 : trialSelected ? 1 : step === 2 ? 1 : 2;

  const goBack = () => {
    if (step > 0) {
      setStep(step === 3 && !trialSelected ? 2 : 0);
      return;
    }
    if (exitHref) router.push(exitHref, { transitionTypes: ["nav-back"] });
    else router.back();
  };

  const [invoiceOpen, setInvoiceOpen] = useState(false);
  // Asked once per meal; the inline panel is desktop only.
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [addonsAskedFor, setAddonsAskedFor] = useState<string | null>(null);
  const offered = offeredAddons(catalog, selections);
  const goNext = () => {
    const phone = typeof matchMedia === "function" && !matchMedia("(min-width: 640px)").matches;
    if (step === 0 && phone && offered.length > 0 && addonsAskedFor !== selections.mealSizeId) {
      setAddonsAskedFor(selections.mealSizeId);
      setAddonsOpen(true);
      return;
    }
    setStep(step === 0 && !trialSelected ? 2 : 3);
  };
  const addonCount = (selections.addonSelections ?? []).reduce((n, a) => n + a.qty, 0);
  const reduce = useReducedMotion();
  const slide = reduce ? 0 : 24;
  const sign = direction === "forward" ? 1 : -1;
  const spring = reduce ? { duration: 0.15 } : { type: "spring" as const, bounce: 0, duration: 0.4 };

  if (bouncing) return null;
  const invoiceSheet = (
      <Sheet bottom open={invoiceOpen && result != null} onClose={() => setInvoiceOpen(false)} title="Price summary">
        {result && (
          <div className="space-y-3 pb-3">
            <PlanSummary
              baseline={catalog.plans.find((p) => p.key === selections.planKey)?.name}
              mealName={catalog.mealSizes.find((m) => m.publicId === selections.mealSizeId)?.name}
              deliveryName={catalog.frequencies.find((f) => f.key === selections.frequencyKey)?.name}
              eatingDays={selections.eatingDays ?? []}
              weeks={selections.durationWeeks}
              startDate={selections.startDate}
              tiffinCount={result.tiffinCount}
              addons={pickedAddons(catalog, selections)}
            />
            <Invoice result={result} />
          </div>
        )}
      </Sheet>
  );
  const builder = (
    <div className="pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-6">
      <SubscribeChrome
        closeHref={closeHref}
        onBack={goBack}
        stepTag={stepLabels[progressIndex]}
        trailing={modes.length > 1 ? <ModeSwitch mode={initialPlanType ?? "tiffin"} options={modes} ask={touched} onPick={() => wizardSession.clearDraft()} hrefFor={(next) => `${window.location.pathname}?mode=${next}`} /> : undefined}
      />

      <Progress steps={CHECKOUT_STEPS} current={0} planParts={stepLabels.length} planAt={progressIndex} planNames={stepLabels} />

      {quote && !quote.partial && quoteChanged(quote.picks, selections) && (
        <div className="mb-5 flex items-center gap-2 c-surface rounded-2xl bg-(--primary-wash) py-2 pr-1 pl-3" role="status">
          <p className="min-w-0 flex-1 text-footnote leading-snug text-pretty sm:text-sm">
            <span className="text-foreground font-semibold">Changed from your estimate</span>
            <span className="text-muted-foreground"> · price will differ</span>
          </p>
          <button
            type="button"
            onClick={() => set({ ...quote.picks, startDate: selections.startDate })}
            className={buttonClass({ variant: "primary", className: "relative !min-h-9 h-9 shrink-0 !px-4 !text-footnote before:absolute before:-inset-y-1 before:inset-x-0 before:content-['']" })}
          >
            Use my estimate
          </button>
        </div>
      )}

      {step === 0 ? (
        <div className="mb-6 flex flex-col gap-3">
          <DeliveryCheck />
          {intro}
        </div>
      ) : (
        <div className="mb-6 empty:hidden"><DeliveryCheck onlyWhenChecked /></div>
      )}

      {selections.mealSizeId && !trialSelected && <BestDeal key={step} vary={step === 0 ? "bundle" : step === 2 ? "frequency" : "duration"} catalog={catalog} selections={selections} set={setByCustomer} />}

      <AnimatePresence mode="popLayout" initial={false} custom={sign}>
        <m.div
          key={step}
          custom={sign}
          initial={{ opacity: 0, x: slide * sign }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -slide * sign }}
          transition={spring}
          onClickCapture={touch}
          onChangeCapture={touch}
        >
          <h2 className="mb-6 text-large-title leading-[1.06] font-bold tracking-[-0.03em] text-balance sm:text-large-title">{questions[progressIndex]}</h2>

          {step === 0 && (
            <div className="flex flex-col gap-6">
              <StepBaseline compact catalog={catalog} selections={selections} set={set} currentPlan={currentPlan} />
              {selections.planKey ? <StepBundle catalog={catalog} selections={selections} set={set} currentPlan={currentPlan} trial={trial} popular={popular[selections.planKey ?? ""] ?? []} initialStyle={initialStyle} styles={stylesFor(selections.planKey)} sections={sections} onSection={onSection} /> : null}
            </div>
          )}
          {step === 2 && !trialSelected && <StepSchedule catalog={catalog} selections={selections} set={set} currentPlan={currentPlan} />}
          {step === 3 && (
            <StepDuration
              catalog={catalog}
              selections={selections}
              set={set}
              result={result}
              sameWeekConflict={sameWeekConflict}
              currentPlan={pickedWindow && !pickedWindow.earliestStart ? null : currentPlan}
              minStartDate={startBound}
              holidayDates={holidayDates}
              holidayNames={holidayNames}
              lastTiffin={lastRunning}
              trial={trialSelected && trial ? { ...trial, weekdays: trialSendDays(trial.weekdays, servesWeekends(catalog, selections), mealAllowedDays(catalog, selections)) } : null}
            />
          )}
        </m.div>
      </AnimatePresence>

      {invoiceSheet}

      <Sheet
        bottom
        open={addonsOpen}
        onClose={() => setAddonsOpen(false)}
        title="Add to every tiffin?"
        footer={
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => {
              setAddonsOpen(false);
              setStep(trialSelected ? 3 : 2);
            }}
          >
            {addonCount > 0 ? "Continue" : "Skip extras"}
          </Button>
        }
      >
        <p className="text-muted-foreground -mt-1 mb-3 text-footnote">Optional extras for your {catalog.mealSizes.find((m) => m.publicId === selections.mealSizeId)?.name ?? "meal"}, billed per tiffin.</p>
        <AddonsPanel bare addons={offered} categoryLabels={catalog.categoryLabels} categoryIcons={catalog.categoryIcons} selections={selections} set={setByCustomer} className="pb-2" />
      </Sheet>

      {trust ? <TrustLine {...trust} /> : null}
      <p className="mt-3 text-footnote text-muted-foreground">
        {/* A new tab keeps the plan being built. */}
        {([["Terms", "/terms"], ["Privacy", "/privacy"], ["Refunds", "/refund-policy"]] as const).map(([label, href]) => (
          <a key={href} href={href} target="_blank" rel="noopener" className="mr-4 inline-flex min-h-6 items-center underline underline-offset-4">{label}</a>
        ))}
      </p>

      <BottomBar note={blocked ?? (result && pickedNote ? `${pickedNote} · ${planTotalNote(catalog, selections, result, money)}` : pickedNote)} className="sm:sticky sm:mt-6 sm:px-0">
        <Button variant="quiet" size="lg" className="w-28 shrink-0" onClick={goBack}>Back</Button>
        {step < 3 ? (
          <Button variant="primary" size="lg" className="flex-1" disabled={!canNext} onClick={goNext}>Next</Button>
        ) : (
          <Button variant="primary" size="lg" className="flex-1" disabled={!canNext} onClick={deploy}>
            Continue to checkout
          </Button>
        )}
      </BottomBar>
    </div>
  );
  if (signIn && atGate) {
    const meal = catalog.mealSizes.find((x) => x.publicId === selections.mealSizeId)?.name;
    return (
      <div className="pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-6">
        <SubscribeChrome closeHref={closeHref} onBack={() => setAtGate(false)} stepTag="Your details" />
        <Progress steps={CHECKOUT_STEPS} current={1} planNames={stepLabels} />
        {result ? (
          <section aria-label="Your plan" className="c-glass-card mb-4 rounded-[20px] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-footnote font-semibold text-muted-foreground">Your plan</p>
                <p className="text-headline leading-tight font-semibold tracking-[-0.02em]">{meal ?? "Your tiffin"}</p>
              </div>
              <button type="button" onClick={() => setInvoiceOpen(true)} className="shrink-0 text-right" aria-label={`${money(result.total)} total. Show the price summary`}>
                <span className="block text-headline font-bold tabular-nums">{money(result.total)}</span>
                <span className="block text-caption text-muted-foreground underline-offset-4 hover:underline">Price details</span>
              </button>
            </div>
            <p className="mt-2 text-footnote text-muted-foreground">
              {[`${result.tiffinCount} tiffins`, `${(selections.eatingDays ?? []).length} a week`, selections.startDate ? `starts ${formatDateOnly(selections.startDate, { mode: "short" })}` : null].filter(Boolean).join(", ")}
            </p>
            <button type="button" onClick={() => setAtGate(false)} className="mt-2 text-footnote font-semibold text-primary underline-offset-4 hover:underline">Edit plan</button>
          </section>
        ) : null}
        <div className="mb-6"><DeliveryCheck /></div>
        <IdentityGate
          googleClientId={signIn.googleClientId}
          oauthError={signIn.oauthError}
          defaultReferralCode={signIn.referralCode}
          next="/checkout"
          onBack={() => setAtGate(false)}
          intro={{ title: "Save your plan.", body: "Enter your email and we'll send a 6-digit code. New here? That creates your account." }}
        />
        {trust ? <TrustLine {...trust} /> : null}
        {invoiceSheet}
      </div>
    );
  }
  if (!checkout) return builder;
  // No wrapper animation: a transform would drag the fixed phone bar, and both bars must stay still.
  return atCheckout ? (
    <Checkout
      {...checkout}
      closeHref={closeHref}
      handoff={{
        selections,
        origin,
        planSteps: [...stepLabels],
        quoteCodes: quote?.codes,
        quoteCoins: quote?.coins,
        onEditPlan: () => { setAtCheckout(false); window.scrollTo({ top: 0 }); },
      }}
    />
  ) : builder;
}

// Only true claims here.
function TrustLine({ rating, reviews, freeDelivery }: { rating: number; reviews: number; freeDelivery: boolean }) {
  return (
    <ul className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-footnote text-muted-foreground" aria-label="Why customers stay">
      {reviews > 0 ? (
        <li className="flex items-center gap-1">
          <Star aria-hidden className="size-3.5 fill-current text-primary" />
          <span><strong className="font-semibold text-foreground tabular-nums">{rating.toFixed(1)}</strong> from {reviews} Google reviews</span>
        </li>
      ) : null}
      <li className="flex items-center gap-1"><PauseCircle aria-hidden className="size-3.5" />Pause or skip any day</li>
      {freeDelivery ? <li className="flex items-center gap-1"><Truck aria-hidden className="size-3.5" />Free delivery</li> : null}
    </ul>
  );
}

// The start date is not part of a quote.
function quoteChanged(quoted: WizardSelections, s: WizardSelections): boolean {
  const key = (x: WizardSelections) =>
    JSON.stringify([x.planKey, x.mealSizeId, x.frequencyKey, (x.eatingDays ?? []).toSorted(), x.durationWeeks, x.addonSelections ?? []]);
  return key(quoted) !== key(s);
}
