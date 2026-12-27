import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "@/lib/web/navigation";
import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import type { DayOfWeek, PlanType } from "@/db/schema/enums";
import type { CategoryRules } from "@/lib/catalog/category-rules";
import type { CatalogMealStyle, ClientCatalogSnapshot } from "@/lib/catalog/types";
import type { CheckoutProps } from "@/lib/checkout/load-props.types";
import { startWindow as windowFor } from "@/lib/dates/start-date";
import { dishDeliveries, healthSteps, mealOptions, mealStepReason, prunePicks, quickMealPicks, setDishPick, sizeChoice, type HealthTrial, type ReleasedMealWeek } from "@/lib/health-form/meal-form";
import { fitSplit, moveMeal, plannedMealDeliveries, splitError, weeklyUnitsOf } from "@/lib/orders/ordering";
import type { PricingResult } from "@/lib/pricing";
import { earliestTrialIso } from "@/lib/trial/schedule";
import { reconcileSelections, selectionIsTrial, type WizardOrigin, type WizardSelections } from "@/lib/wizard/selections";
import { wizardSession } from "@/lib/wizard/session";
import { useReprice } from "@/lib/wizard/use-reprice";

export type HealthFormProps = {
  catalog: ClientCatalogSnapshot;
  rules: CategoryRules;
  weeks: ReleasedMealWeek[];
  trial: HealthTrial;
  initial: WizardSelections;
  today: Date;
  holidayDates: string[];
  origin: WizardOrigin;
  closeHref: string;
  startBound?: string | null;
  lastTiffin?: string | null;
  quote?: { picks: WizardSelections; codes: string[]; coins?: number } | null;
  promoCodes?: string[];
  checkout?: CheckoutProps;
  signIn?: { googleClientId: string | null; oauthError: string | null; referralCode: string };
  modes: { mode: PlanType; label: string }[];
  intro?: ReactNode;
  /** Set when this form is a weekly section inside the TiffinGrab builder (Bowls): the diet and section rows, and the way back to size cards. */
  section?: {
    style: string;
    diets: { key: string; name: string }[];
    stylesFor: (dietPlanKey: string) => CatalogMealStyle[];
    onLeave: (dietPlanKey: string, style: string) => void;
  };
};

type Form = { s: WizardSelections; wanted: number; pickedFor: string[] };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function plan(p: HealthFormProps, s: WizardSelections) {
  const isTrial = selectionIsTrial(p.catalog, s);
  const options = mealOptions(p.catalog, s);
  const weekdays = (options.find((o) => o.key === s.frequencyKey)?.weekdays ?? []) as DayOfWeek[];
  const allowed: DayOfWeek[] = isTrial ? (p.trial?.weekdays ?? []) : weekdays;
  const tomorrow = isTrial && p.trial ? earliestTrialIso(p.today, p.trial.weekdays) : addDaysIso(utcIso(p.today), 1);
  const window = { ...windowFor(tomorrow, p.startBound, allowed, new Set(p.holidayDates)), allowed };
  let planned: { date: string; units: number }[] = [];
  if (s.startDate && allowed.length) {
    if (isTrial) {
      if (s.trialDays) planned = plannedMealDeliveries({ startDate: s.startDate, durationWeeks: s.durationWeeks, unitsPerDelivery: [s.trialDays], trial: true }, allowed);
    } else if (splitError(s.unitsPerDelivery ?? [], { deliveryDays: weekdays.length, ...p.rules.limits, trial: false }) === null) {
      planned = plannedMealDeliveries({ startDate: s.startDate, durationWeeks: s.durationWeeks, unitsPerDelivery: s.unitsPerDelivery!, trial: false }, weekdays);
    }
  }
  const meal = p.catalog.mealSizes.find((m) => m.publicId === s.mealSizeId);
  const offered = dishDeliveries(planned, p.weeks, meal, p.rules.template);
  return { isTrial, options, weekdays, window, planned, offered };
}

/** Brings a cart to a state the server accepts. */
function settle(p: HealthFormProps, st: Form): Form {
  const s: WizardSelections = { ...st.s, eatingDays: [], addonSelections: [] };
  const { regular } = sizeChoice(p.catalog, s.planKey);
  if (s.mealSizeId === "" && regular.length === 1) s.mealSizeId = regular[0]!.publicId;
  // One length on offer has no picker, so it has to be set here.
  if (p.catalog.durations?.length === 1) s.durationWeeks = p.catalog.durations[0]!.weeks;
  const isTrial = selectionIsTrial(p.catalog, s);
  const options = mealOptions(p.catalog, s);
  if (!options.some((o) => o.key === s.frequencyKey)) s.frequencyKey = options.length === 1 ? options[0]!.key : "";
  const weekdays = (options.find((o) => o.key === s.frequencyKey)?.weekdays ?? []) as DayOfWeek[];
  let wanted = st.wanted;
  if (isTrial) {
    delete s.unitsPerDelivery;
    if (p.trial) s.trialDays = clamp(s.trialDays ?? p.trial.minMeals, p.trial.minMeals, p.trial.maxMeals);
  } else {
    delete s.trialDays;
    if (weekdays.length) {
      s.unitsPerDelivery = fitSplit(s.unitsPerDelivery?.length ? s.unitsPerDelivery : [wanted], weekdays, p.rules);
      wanted = weeklyUnitsOf(s.unitsPerDelivery);
    } else delete s.unitsPerDelivery;
  }
  const { window } = plan(p, s);
  if (window.allowed.length) {
    const ok = s.startDate !== "" && s.startDate >= window.minDate && window.allowed.includes(weekdayKey(parseIsoDateUtc(s.startDate))) && !p.holidayDates.includes(s.startDate);
    if (!ok) s.startDate = window.earliest;
  }
  if (s.dishPicks) {
    const kept = prunePicks(s.dishPicks, plan(p, s).offered, st.pickedFor);
    if (kept.length) s.dishPicks = kept;
    else delete s.dishPicks;
  }
  return { s, wanted: clamp(wanted, p.rules.limits.min, p.rules.limits.max), pickedFor: st.pickedFor };
}

/** A saved cart's picks count as made against the deliveries it plans today. */
function start(p: HealthFormProps, initial: WizardSelections, saved = false): Form {
  let s = reconcileSelections(p.catalog, initial);
  const first = s.planKey == null ? p.catalog.plans[0] : undefined;
  if (first) s = reconcileSelections(p.catalog, { ...s, planKey: first.key, mealSlots: first.offeredSlots ?? [] });
  if (!Array.isArray(s.dishPicks)) delete s.dishPicks;
  const pickedFor = saved && s.dishPicks ? plan(p, s).planned.map((d) => d.date) : [];
  return settle(p, { s, wanted: weeklyUnitsOf(s.unitsPerDelivery ?? null) || (quickMealPicks(p.rules.limits)[0] ?? p.rules.limits.min), pickedFor });
}

export function useHealthForm(p: HealthFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<Form>(() => start(p, p.initial));
  const [step, setStep] = useState(0);
  // The customer's own choices, never a default or prefill.
  const [touched, setTouched] = useState(false);
  const [price, setPrice] = useState<{ result: PricingResult | null; loading: boolean; error: boolean; cart?: string }>({ result: null, loading: false, error: false });
  const [attempt, setAttempt] = useState(0);
  const { s } = form;

  // A cart saved earlier in this tab; another category's cart names a plan this catalog lacks.
  useEffect(() => {
    if (p.quote || wizardSession.origin() !== p.origin) return;
    const saved = wizardSession.selections();
    if (!saved || saved.planKey == null || !p.catalog.plans.some((x) => x.key === saved.planKey)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(start(p, { ...p.initial, ...saved }, true));
    setTouched(true);
    // Mount-only restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { isTrial, options, weekdays, window, planned, offered } = plan(p, s);
  const steps = healthSteps({ trial: isTrial });
  const at = Math.min(step, steps.length - 1);
  const reason = mealStepReason(steps[at]!, p.catalog, s, { rules: p.rules, trial: p.trial, isTrial, mealsPerWeek: form.wanted, planned });

  const update = (f: (st: Form) => Form) => {
    setTouched(true);
    setForm((st) => settle(p, f(st)));
  };
  const set = (patch: Partial<WizardSelections>) => update((st) => ({ ...st, s: { ...st.s, ...patch } }));
  const setMealsPerWeek = (n: number) => {
    const wanted = clamp(n, p.rules.limits.min, p.rules.limits.max);
    // Re-picking the same count must not even out a split the customer made.
    if (wanted === form.wanted) return;
    update((st) => ({ ...st, wanted, s: { ...st.s, unitsPerDelivery: undefined } }));
  };
  const moveMealBetween = (from: number, to: number) => update((st) => ({ ...st, s: { ...st.s, unitsPerDelivery: moveMeal(st.s.unitsPerDelivery ?? [], from, to) } }));
  const setTrialMeals = (n: number) => { if (n !== s.trialDays) set({ trialDays: n }); };
  const setPick = (delivery: number, dishId: string, quantity: number) =>
    update((st) => {
      const date = plan(p, st.s).planned[delivery]?.date;
      if (!date) return st;
      const pickedFor = [...st.pickedFor];
      pickedFor[delivery] = date;
      return { ...st, pickedFor, s: { ...st.s, dishPicks: setDishPick(st.s.dishPicks ?? [], delivery, dishId, quantity) } };
    });

  const clearPicks = () =>
    update((st) => {
      const next = { ...st.s };
      delete next.dishPicks;
      return { ...st, s: next, pickedFor: [] };
    });

  const goNext = () => { if (reason === null && at < steps.length - 1) setStep(at + 1); };
  const goBack = () => (at > 0 ? setStep(at - 1) : router.push(p.closeHref));

  const priced = s.mealSizeId !== "" && (isTrial ? s.trialDays != null && s.startDate !== "" : weekdays.length > 0 && splitError(s.unitsPerDelivery ?? [], { deliveryDays: weekdays.length, ...p.rules.limits, trial: false }) === null);
  // Dish picks never change the price, so they don't re-quote.
  const cart = { ...s };
  delete cart.dishPicks;
  const cartKey = JSON.stringify(cart);
  useReprice(
    () => (priced ? [cart, undefined, s.planKey ?? undefined] : null),
    {
      onStart: () => setPrice((x) => ({ ...x, loading: true, error: false })),
      onSkip: () => setPrice((x) => (x.result || x.loading || x.error ? { result: null, loading: false, error: false } : x)),
      onResult: (r) => setPrice("error" in r ? { result: null, loading: false, error: true } : { result: r.pricing, loading: false, error: false, cart: cartKey }),
      onError: () => setPrice({ result: null, loading: false, error: true }),
    },
    [cartKey, priced, attempt],
  );

  // Never show another cart's quote while this one's is on the way.
  const quoted = priced && price.cart === cartKey;

  return {
    s, set, step: at, steps, goNext, goBack, isTrial, mealsPerWeek: form.wanted, setMealsPerWeek, moveMealBetween, setTrialMeals,
    options, deliveryWeekdays: weekdays, planned, offered, setPick, clearPicks, pickedFor: form.pickedFor, reason,
    result: quoted ? price.result : null, priceState: { loading: price.loading || (priced && !price.error && !quoted), error: price.error }, retryPrice: () => setAttempt((n) => n + 1),
    startWindow: window, touched,
  };
}

export type HealthFormState = ReturnType<typeof useHealthForm>;
