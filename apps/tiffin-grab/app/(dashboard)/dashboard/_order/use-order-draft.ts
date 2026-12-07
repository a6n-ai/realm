"use client";

import { useDebouncedAsync } from "@foundry/ui/use-debounced-async";
import { round2 } from "@foundry/commons/util/money";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { useDeliveryArea } from "@/components/address/delivery-area";
import { deliveryOptionFits } from "@/lib/catalog/plan-type";
import { dropOffCatalog, NO_DROP_OFF, validDropOff, type DropOffValue } from "@/lib/catalog/drop-off";
import type { PricingResult } from "@/lib/pricing";
import { unwrapAction } from "@/lib/actions/unwrap";
import type { CreateOrderInput } from "@/lib/orders/create-order";
import {
  listCheckoutPaymentMethods,
  type CheckoutPaymentMethod,
} from "@/lib/wizard/actions";
import type { AdminOrderCreated } from "./admin-order-created-dialog";
import { eatingDaysError, frequencyFits, type DayOfWeek, WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { DEFAULT_EATING_DAYS, tiffinBounds } from "@/lib/wizard/selections";
import { orderFormSchema, type OrderFormInput, type OrderFormValues } from "./order-schema";
import { appToday } from "@/lib/dates/start-date";
import { earliestTrialIso, nextTrialStart, trialSendDays, type TrialSettings } from "@/lib/trial/schedule";
import { convertInquiry, customerOrderContext, orderFormDeliveryOptions, previewPrice, repCouponInfo, trialFormSettings, type CustomerOrderContext, type RepCouponInfo, type StaffCoinPreview, type StaffPricePreview, type StaffCouponPreview } from "./actions";
import { plannedSchedule } from "@/components/wizard/schedule-card";
import { evenSplit, plannedMealDeliveries, splitError } from "@/lib/orders/ordering";
import {
  buildOrderInput, eligibleAddonsFor, estimateCopyText, estimateLink, fitSplit, missingFields, moveMeal, multiDayTrialPicks, orderingFlipDrops, planRules, previewKey,
  renewalStartDay, trialMode,
  type Catalog,
} from "./order-draft";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import { formatMoney } from "@foundry/commons";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { useAppCurrency } from "@/components/app-currency";
import { toast } from "@foundry/ui/toast";

export type EnabledSlot = { key: string; label: string };

const FIELD_LABELS: Record<string, string> = {
  email: "Email",
  phone: "Phone",
  planKey: "Diet",
  mealSizeId: "Meal size",
  frequencyKey: "Delivery days",
  eatingDays: "Eating days",
  persons: "Persons",
  mealSlots: "Meals",
  durationWeeks: "Duration",
  startDate: "Start date",
  addressLine: "Street address",
  city: "City",
  postalCode: "Postal code",
  unitsPerDelivery: "Meals",
};

const NO_CUSTOMER: CustomerOrderContext = { renewFrom: null, plans: [], conflict: false, addresses: [] };

type DeliveryOptions = Awaited<ReturnType<typeof orderFormDeliveryOptions>>;

/** What an estimate's side panel shows and drives: the live price and the customer coupon lane. */
export type EstimateState = {
  preview: PricingResult | null;
  error: string | null;
  copyText: string | null;
  /** The long subscribe link inside copyText, so the panel can swap in a short /q/ link. */
  link: string | null;
  coupons: StaffCouponPreview | null;
  /** The matched customer's coins on this quote; null for a new customer. */
  coins: StaffCoinPreview | null;
  /** Kitchen COGS for this quote; caps staff codes so the plan isn't sold below cost. */
  costFloor: number | null;
  /** Largest staff discount that still stays above cost; null when cost is unset. */
  maxStaffDiscount: number | null;
  /** Cost and margin of this quote; null when no cost is known. */
  costing: StaffPricePreview["costing"];
  /** How many coins the customer wants to use; "max" (the default) takes all this order allows. */
  setCoins: (coins: number | "max") => void;
  codes: string[];
  apply: (code: string) => void;
  remove: (code: string) => void;
  applyAll: (codes: string[]) => void;
};

export type OrderDraftParams = {
  estimateOnly?: boolean;
  onEstimate?: (e: EstimateState) => void;
  page?: "order" | "payment";
  onContinue?: () => void;
  /** True when the parent renders a review summary on the payment page. */
  hasSummary: boolean;
  inquiryId: string;
  contact: { fullName: string; phone: string; email: string };
  catalog: Catalog;
  enabledSlots: EnabledSlot[];
  prefill?: Partial<OrderFormInput>;
  onCreate?: (order: CreateOrderInput) => Promise<AdminOrderCreated>;
  onReview?: (draft: { order: CreateOrderInput; preview: PricingResult }) => void;
};

export function useOrderDraft({
  inquiryId, contact, catalog, enabledSlots, prefill, onCreate, onReview, page, onContinue, hasSummary,
  estimateOnly = false, onEstimate,
}: OrderDraftParams) {
  const currency = useAppCurrency();
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PricingResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [repInfo, setRepInfo] = useState<RepCouponInfo | null>(null);
  const [discount, setDiscount] = useState(0);
  const [discountOpen, setDiscountOpen] = useState(false);
  // The customer coupon code on this order; the preview says whether it landed.
  // Every code staff entered; the preview says which landed and why the others didn't.
  const [couponCodes, setCouponCodes] = useState<string[]>([]);
  const [couponInput, setCouponInput] = useState("");
  const [coupons, setCoupons] = useState<StaffCouponPreview | null>(null);
  const [costFloor, setCostFloor] = useState<number | null>(null);
  const [maxStaffDiscount, setMaxStaffDiscount] = useState<number | null>(null);
  const [costing, setCosting] = useState<StaffPricePreview["costing"]>(null);
  // An estimate shows the best price (all allowed coins); a real order spends none until staff opt in.
  const [coinsWanted, setCoinsWanted] = useState<number | "max">(estimateOnly ? "max" : 0);
  const [coinPreview, setCoinPreview] = useState<StaffCoinPreview | null>(null);
  // Whose wallet coinPreview was priced against. An order only spends coins for that same contact, so a
  // submit made after switching customer, before the new preview lands, can't carry the old wallet's count.
  const coinPreviewFor = useRef<string | null>(null);
  const walletKey = (formEmail: string) => `${formEmail.trim().toLowerCase()}|${contact.email.trim().toLowerCase()}|${contact.phone}`;
  const removeCoupon = (code: string) => setCouponCodes((cs) => cs.filter((c) => c !== code.toUpperCase()));
  const applyCoupon = (code: string) => {
    const next = code.trim().toUpperCase();
    if (next) setCouponCodes((cs) => (cs.includes(next) ? cs : [...cs, next]));
    setCouponInput("");
  };
  // Stable, and leaves the typed coupon alone: the staff-code field re-applies its code on every change of this.
  const applyStaffCode = useCallback((code: string) => setCouponCodes((cs) => (cs.includes(code.toUpperCase()) ? cs : [...cs, code.toUpperCase()])), []);
  // Apply all: offer every listed code, let the server pick the best combination, then drop
  // the ones that didn't make it so only real savings stay on the order.
  const bulkCodes = useRef<string[] | null>(null);
  const applyAllCoupons = (codes: string[]) => {
    const fresh = codes.map((c) => c.toUpperCase()).filter((c) => !couponCodes.includes(c));
    if (fresh.length === 0) return;
    bulkCodes.current = fresh;
    setCouponCodes((cs) => [...cs, ...fresh]);
  };
  const [paymentMethods, setPaymentMethods] = useState<CheckoutPaymentMethod[]>([]);
  const [paymentMethodId, setPaymentMethodId] = useState<string | null>(null);
  const [created, setCreated] = useState<AdminOrderCreated | null>(null);
  const [successOpen, setSuccessOpen] = useState(false);
  const [trialSettings, setTrialSettings] = useState<TrialSettings | null>(null);
  const [pickedDays, setPickedDays] = useState<DayOfWeek[]>([]);
  const [trialMeals, setTrialMeals] = useState(1);
  const [deliveryOptions, setDeliveryOptions] = useState<DeliveryOptions | null>(null);
  // A picked saved address (its fields and notes come from the address book), or null for a typed one.
  const [addressPublicId, setAddressPublicId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [addressTagId, setAddressTagId] = useState<string | null>(null);
  const [dropOff, setDropOff] = useState<DropOffValue>(NO_DROP_OFF);

  const defaultSlots = enabledSlots.some((s) => s.key === "lunch")
    ? ["lunch"]
    : enabledSlots.slice(0, 1).map((s) => s.key);

  const form = useForm<OrderFormInput, unknown, OrderFormValues>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: {
      planKey: "",
      mealSizeId: "",
      frequencyKey: catalog.frequencies.find((f) => f.weekdays?.length)?.key ?? "",
      eatingDays: DEFAULT_EATING_DAYS.slice(0, tiffinBounds(catalog).max),
      persons: 1,
      mealSlots: defaultSlots,
      includeSaturday: false,
      includeSunday: false,
      durationWeeks: catalog.durations[0]?.weeks ?? 1,
      startDate: "",
      addonSelections: [],
      email: contact.email,
      phone: contact.phone,
      addressLine: "",
      city: "",
      postalCode: "",
      ...prefill,
    },
  });

  const submitting = form.formState.isSubmitting;

  const planKey = form.watch("planKey");
  const mealSizeId = form.watch("mealSizeId");
  const frequencyKey = form.watch("frequencyKey");
  const eatingDays = form.watch("eatingDays") as DayOfWeek[];
  const persons = form.watch("persons");
  const mealSlots = form.watch("mealSlots");
  const durationWeeks = form.watch("durationWeeks");
  const startDate = form.watch("startDate");
  const addonSelections = form.watch("addonSelections") ?? [];
  const unitsPerDelivery = (form.watch("unitsPerDelivery") ?? []) as number[];
  const addressLine = form.watch("addressLine");
  const city = form.watch("city");
  const postalCode = form.watch("postalCode");
  const email = form.watch("email");
  const phone = form.watch("phone");
  const deliveryArea = useDeliveryArea(postalCode);
  // First free day after the customer's running plans; the new plan renews from there.
  const planFoodCategory = catalog.plans.find((p) => p.key === planKey)?.foodCategory ?? "tiffin";
  const rules = planRules(catalog, planKey);
  const quantity = rules?.ordering === "quantity";
  const customerFound = useDebouncedAsync(`${email ?? ""}|${contact.phone}|${planFoodCategory}`, () => customerOrderContext(email ?? "", contact.phone, planFoodCategory), 300, NO_CUSTOMER);
  const customerCtx = customerFound.key == null ? NO_CUSTOMER : customerFound.value;
  const renewFrom = customerCtx.renewFrom;

  // The picked size's allowed days: only frequencies that deliver on them are offered (non-veg only, Tue/Thu veg-only).
  const sizeDays = catalog.mealSizes.find((m) => m.id === mealSizeId)?.allowedDays ?? null;
  const deliveryFrequencies = catalog.frequencies.filter((f) => f.weekdays?.length && frequencyFits(f.weekdays as DayOfWeek[], sizeDays) && deliveryOptionFits(f.foodCategory, catalog.plans.find((p) => p.key === planKey)?.foodCategory) && (!quantity || (f.weekdays?.length ?? 0) <= 2));
  const pickedFreq = catalog.frequencies.find((f) => f.key === frequencyKey);
  useEffect(() => {
    if (planKey && pickedFreq && (!deliveryOptionFits(pickedFreq.foodCategory, catalog.plans.find((p) => p.key === planKey)?.foodCategory) || (quantity && !deliveryFrequencies.some((f) => f.key === pickedFreq.key)))) {
      form.setValue("frequencyKey", deliveryFrequencies[0]?.key ?? "", { shouldDirty: true, shouldValidate: true });
    }
  }, [planKey, pickedFreq, catalog.plans, deliveryFrequencies, quantity, form]);
  const bounds = tiffinBounds(catalog);
  const deliveryDays = (deliveryFrequencies.find((f) => f.key === frequencyKey)?.weekdays ?? []) as DayOfWeek[];
  const toggleEating = (d: DayOfWeek) => {
    const next = eatingDays.includes(d)
      ? (eatingDays.length > bounds.min ? eatingDays.filter((x) => x !== d) : eatingDays)
      : eatingDays.length < bounds.max ? [...eatingDays, d] : eatingDays;
    form.setValue("eatingDays", WEEK_DAYS.filter((x) => next.includes(x)), { shouldDirty: true, shouldValidate: true });
  };

  // Refits the current split (a prefilled one survives) to the picked option and the weekly limits.
  const refitSplit = useEffectEvent(() => {
    if (!quantity || !rules || deliveryDays.length === 0) return;
    const current = form.getValues("unitsPerDelivery");
    const next = fitSplit(current, deliveryDays, rules);
    if (next.join() !== (current ?? []).join()) form.setValue("unitsPerDelivery", next, { shouldDirty: true, shouldValidate: true });
  });
  useEffect(() => refitSplit(), [quantity, frequencyKey, deliveryDays.join()]);

  // Add-ons and the split belong to one ordering; leaving it drops what the other side can't carry.
  const wasQuantity = useRef(quantity);
  const resetForOrdering = useEffectEvent(() => {
    if (wasQuantity.current === quantity) return;
    wasQuantity.current = quantity;
    const drops = orderingFlipDrops(quantity);
    if (drops.addons && form.getValues("addonSelections")?.length) form.setValue("addonSelections", []);
    if (drops.split && form.getValues("unitsPerDelivery") !== undefined) form.setValue("unitsPerDelivery", undefined);
  });
  useEffect(() => resetForOrdering(), [quantity]);

  const setMealsPerWeek = (n: number) => {
    if (!rules || deliveryDays.length === 0) return;
    form.setValue("unitsPerDelivery", evenSplit(n, deliveryDays, rules.weekStartDay), { shouldDirty: true, shouldValidate: true });
  };
  const moveMealBetween = (from: number, to: number) => {
    form.setValue("unitsPerDelivery", moveMeal(unitsPerDelivery, from, to), { shouldDirty: true, shouldValidate: true });
  };

  const durations = [...new Map(catalog.durations.map((d) => [d.weeks, d])).values()].sort((a, b) => a.weeks - b.weeks);
  const mealsForPlan = catalog.mealSizes.filter((m) => !planKey || m.diet === planKey);
  const selectedSize = catalog.mealSizes.find((m) => m.id === mealSizeId);
  const isTrial = selectedSize?.trial === true;
  const eligibleAddons = eligibleAddonsFor(selectedSize, { trial: isTrial, quantity });
  const qtyFor = (key: string) => addonSelections.find((s) => s.key === key)?.qty ?? 0;
  const setAddonQty = (key: string, qty: number) => {
    const rest = addonSelections.filter((s) => s.key !== key);
    form.setValue("addonSelections", qty > 0 ? [...rest, { key, qty }] : rest, { shouldDirty: true });
  };
  // Trial send days for this meal: no Sat/Sun when it has no weekend dish.
  const trialWeekdays = trialSettings ? trialSendDays(trialSettings.weekdays, selectedSize?.servesWeekends ?? true, selectedSize?.allowedDays) : [];
  const trialOpen = isTrial && trialSettings?.maxDays != null && trialSettings.maxDays >= 1 && trialWeekdays.length > 0;
  const baseMinStart = isTrial && trialSettings
    ? earliestTrialIso(appToday(catalog.timezone, catalog.cutoffHour), trialWeekdays)
    : addDaysIso(utcIso(appToday(catalog.timezone, catalog.cutoffHour)), 1);
  const renewalBound = renewFrom != null && renewFrom > baseMinStart;
  const minStart = renewalBound ? renewFrom : baseMinStart;
  // The renewal date itself may fall on a non-start day; offer the first one on/after it.
  const { multiDay: multiDayTrial, mealMin: trialMealMin, mealMax: trialMealMax } = trialMode(quantity, trialSettings?.maxDays ?? null, trialSettings?.minUnits ?? null);
  const renewalStart = !renewalBound
    ? null
    : isTrial
      ? nextTrialStart(renewFrom, multiDayTrialPicks(pickedDays, trialWeekdays, multiDayTrial ? (trialSettings?.maxDays ?? 0) : 0)) ?? renewFrom
      : renewalStartDay(renewFrom, { quantity, deliveryWeekdays: deliveryDays });
  const realPayments = paymentMethods.length > 0;
  const trialMax = trialSettings?.maxDays ?? 0;
  const trialFrequencyName = catalog.frequencies.find((f) => f.key === trialSettings?.frequencyKey)?.name;
  const trialKey = `${trialWeekdays.join()}|${trialMax}`;
  // A typed date passes through partial years (0002-10-06) that the parser rejects; treat those as no date yet.
  const startDay = (() => {
    try {
      return startDate ? (weekdayKey(parseIsoDateUtc(startDate)) as DayOfWeek) : null;
    } catch {
      return null;
    }
  })();
  // A one-day trial has nothing to pick: the start date is the day.
  const trialPicks = multiDayTrial ? pickedDays : startDay && trialWeekdays.includes(startDay) ? [startDay] : [];
  const trialStartOk = !isTrial || (!!startDay && trialPicks.includes(startDay));
  const freqRow = deliveryFrequencies.find((f) => f.key === frequencyKey);
  const splitProblem = quantity && !isTrial && rules
    ? splitError(unitsPerDelivery, { deliveryDays: deliveryDays.length, ...rules.limits, trial: false })
    : null;
  const mealSchedule = quantity && startDate && startDay && (isTrial ? trialStartOk : !splitProblem)
    ? plannedMealDeliveries(
        { startDate, durationWeeks: Number(durationWeeks), unitsPerDelivery: isTrial ? [trialMeals] : unitsPerDelivery, trial: isTrial },
        isTrial ? [startDay] : deliveryDays,
      )
    : null;
  const schedule = quantity ? null : plannedSchedule(
    isTrial
      ? { kind: "trial", startDate, picks: trialStartOk ? trialPicks : [] }
      : { kind: "weekly", startDate, durationWeeks: Number(durationWeeks), frequency: freqRow ? { key: freqRow.key, weekdays: freqRow.weekdays ?? null, template: catalog.foodCategories?.find((c) => c.key === freqRow.foodCategory)?.template } : null, eatingDays },
  );

  // Keep the picks inside the send days and the max; default to the first send day.
  const clampPickedDays = useEffectEvent(() => {
    setPickedDays((prev) => {
      const kept = trialWeekdays.filter((d) => prev.includes(d)).slice(0, trialMax);
      return kept.length ? kept : trialWeekdays.slice(0, 1);
    });
  });
  useEffect(() => clampPickedDays(), [trialKey]);

  const clampTrialMeals = useEffectEvent(() => {
    if (trialMealMax >= trialMealMin) setTrialMeals((m) => Math.min(Math.max(m, trialMealMin), trialMealMax));
  });
  useEffect(() => clampTrialMeals(), [trialMealMin, trialMealMax]);

  // An estimate switches customer without remounting, so the plan picked so far survives.
  const copyContactToForm = useEffectEvent(() => {
    if (estimateOnly) {
      form.setValue("email", contact.email);
      form.setValue("phone", contact.phone);
    }
  });
  useEffect(() => copyContactToForm(), [estimateOnly, contact.email, contact.phone]);

  // Renewal: an empty or now-overlapping start jumps to the day after the current plan.
  const startOnRenewal = useEffectEvent(() => {
    if (!renewalStart) return;
    if (!startDate || startDate < renewFrom!) form.setValue("startDate", renewalStart, { shouldDirty: true, shouldValidate: true });
  });
  useEffect(() => startOnRenewal(), [renewalStart]);

  // A trial starts on a picked day; move the start date there when the picks change.
  const moveTrialStart = useEffectEvent(() => {
    if (!isTrial || pickedDays.length === 0 || (multiDayTrial ? trialStartOk : !!startDate) && startDate >= minStart) return;
    const next = nextTrialStart(startDate && startDate > minStart ? startDate : minStart, multiDayTrial ? pickedDays : trialWeekdays);
    if (next) form.setValue("startDate", next, { shouldDirty: true, shouldValidate: true });
  });
  useEffect(() => moveTrialStart(), [isTrial, multiDayTrial, pickedDays.join()]);

  const fixMealSize = useEffectEvent(() => {
    if (!mealSizeId) return;
    if (mealsForPlan.some((m) => m.id === mealSizeId)) return;
    form.setValue("mealSizeId", mealsForPlan[0]?.id ?? "");
  });
  useEffect(() => fixMealSize(), [planKey]);

  // Add-on eligibility follows the meal size; a stale pick would fail pricing.
  // A renewal prefill sets size and add-ons together, so it skips this reset once.
  const keepAddonsOnce = useRef(false);
  const resetAddons = useEffectEvent(() => {
    if (keepAddonsOnce.current) {
      keepAddonsOnce.current = false;
      return;
    }
    if (form.getValues("addonSelections")?.length) form.setValue("addonSelections", []);
  });
  useEffect(() => resetAddons(), [mealSizeId]);

  useEffect(() => {
    let cancelled = false;
    orderFormDeliveryOptions()
      .then((o) => { if (!cancelled) setDeliveryOptions(o); })
      .catch(() => { if (!cancelled) toast.error("Couldn't load delivery options. Reload to try again."); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    trialFormSettings(planFoodCategory)
      .then((s) => {
        if (cancelled) return;
        setTrialSettings(s);
      })
      .catch(() => { if (!cancelled) setTrialSettings(null); });
    return () => { cancelled = true; };
  }, [planFoodCategory]);

  useEffect(() => {
    let cancelled = false;
    listCheckoutPaymentMethods()
      .then((methods) => {
        if (cancelled) return;
        setPaymentMethods(methods);
        if (methods.length > 0) setPaymentMethodId((prev) => prev ?? methods[0]!.id);
      })
      .catch(() => {
        if (!cancelled) setPaymentMethods([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const buildInput = (v: OrderFormValues): CreateOrderInput =>
    buildOrderInput(v, {
      mealSizes: catalog.mealSizes,
      trialFrequencyKey: trialSettings?.frequencyKey ?? undefined,
      trialPicks,
      quantity,
      trialMeals,
      contact,
      notes,
      addressTagId,
      dropOff,
      addressPublicId,
      realPayments,
      paymentMethodId,
      couponCodes,
      repInfo,
      discount,
      // What the preview settled on, so the order spends exactly the coins the shown total assumes.
      coins: estimateOnly || coinPreviewFor.current !== walletKey(v.email ?? "") ? undefined : (coinPreview?.used ?? 0),
    });


  const shownPreview = preview;
  const subtotal = shownPreview?.subtotal ?? 0;
  const allowanceCeiling = repInfo?.available
    ? round2(Math.min((subtotal * repInfo.capPct) / 100, repInfo.capAmount))
    : 0;
  const ceiling = maxStaffDiscount == null
    ? allowanceCeiling
    : round2(Math.min(allowanceCeiling, maxStaffDiscount));

  useEffect(() => {
    let cancelled = false;
    repCouponInfo().then((r) => { if (!cancelled) setRepInfo(r); }).catch(() => { if (!cancelled) setRepInfo(null); });
    return () => { cancelled = true; };
  }, []);

  const capDiscount = useEffectEvent(() => {
    if (!mealSizeId || !planKey) return;
    let cancelled = false;
    const repCode = repInfo?.available && !estimateOnly ? repInfo.code : undefined;
    const pricedFor = walletKey(email ?? "");
    previewPrice(
      buildInput({
        planKey,
        mealSizeId,
        frequencyKey,
        eatingDays,
        persons: Number(persons),
        mealSlots,
        includeSaturday: eatingDays.includes("sat"),
        includeSunday: eatingDays.includes("sun"),
        durationWeeks: Number(durationWeeks),
        startDate,
        addonSelections,
        unitsPerDelivery,
        email: email ?? "",
        phone: String(phone ?? ""),
        addressLine: addressLine ?? "",
        city: city ?? "",
        postalCode: postalCode ?? "",
      }),
      repCode,
      discount > 0 ? discount : undefined,
      coinsWanted,
    )
      .then((r) => {
        if (cancelled) return;
        setPreview("error" in r ? null : r.preview);
        setCoupons("error" in r ? null : r.coupons);
        setCoinPreview("error" in r ? null : r.coins);
        setCostFloor("error" in r ? null : r.costFloor);
        setMaxStaffDiscount("error" in r ? null : r.maxStaffDiscount);
        setCosting("error" in r ? null : r.costing);
        coinPreviewFor.current = "error" in r ? null : pricedFor;
        const bulk = bulkCodes.current;
        if (bulk && !("error" in r)) {
          bulkCodes.current = null;
          const drop = bulk.filter((c) => !r.coupons.applied.some((a) => a.code.toUpperCase() === c));
          if (drop.length) setCouponCodes((cs) => cs.filter((c) => !drop.includes(c)));
        }
        setPreviewError("error" in r ? r.error : null);
      })
      .catch(() => {
        if (cancelled) return;
        setPreview(null);
        setCoinPreview(null);
        setCostFloor(null);
        setMaxStaffDiscount(null);
        setCosting(null);
        coinPreviewFor.current = null;
        setPreviewError("Couldn't price this order. Check your connection and try again.");
      });
    return () => { cancelled = true; };
    // Postal code's first letter is its province, which sets the tax rate; the rest is per-keystroke noise.
    // email/addressLine/city/full postalCode intentionally excluded — they don't affect
    // pricing and are per-keystroke, so including them would refire preview on every
    // character typed. contact.fullName/phone are included since buildInput reads
    // them (stale otherwise if a future field starts depending on them for price).
  });
  useEffect(() => capDiscount(), [planKey, mealSizeId, frequencyKey, eatingDays, persons, mealSlots, durationWeeks, startDate, JSON.stringify(addonSelections), discount, couponCodes.join(), repInfo, paymentMethodId, contact.fullName, contact.phone, phone, contact.email, trialPicks.join(), isTrial, addressTagId, dropOff.tagId, dropOff.strategyIds.join(), postalCode?.trim().charAt(0).toUpperCase(), coinsWanted, previewKey({ unitsPerDelivery, trialMeals })]);

  const defaultAddress = useEffectEvent(() => {
    if (discount > ceiling) setDiscount(ceiling);
  });
  useEffect(() => defaultAddress(), [ceiling]);

  const dropOffs = dropOffCatalog(deliveryOptions?.deliveryCharges ?? undefined, deliveryOptions?.waivers);

  function pickSavedAddress(id: string | null) {
    setAddressPublicId(id);
    const a = customerCtx.addresses.find((x) => x.publicId === id);
    if (!a) return;
    for (const [key, value] of [["addressLine", a.addressLine], ["city", a.city], ["postalCode", a.postalCode]] as const) {
      form.setValue(key, value ?? "", { shouldDirty: true, shouldValidate: true });
    }
    setNotes(a.deliveryInstructions ?? "");
    setDropOff(validDropOff(dropOffs, a.dropOff));
  }

  /** Fill the plan from an earlier order (Renew last plan). Start date is left to the renewal rule. */
  function applyPrefill(prefill: Partial<OrderFormInput>, addressPublicId: string | null) {
    const { startDate: _start, email: _email, phone: _phone, ...plan } = prefill;
    if (plan.mealSizeId && plan.mealSizeId !== form.getValues("mealSizeId")) keepAddonsOnce.current = true;
    for (const [key, value] of Object.entries(plan) as [keyof OrderFormInput, OrderFormInput[keyof OrderFormInput]][]) {
      if (value !== undefined) form.setValue(key, value as never, { shouldDirty: true, shouldValidate: true });
    }
    if (addressPublicId && customerCtx.addresses.some((a) => a.publicId === addressPublicId)) pickSavedAddress(addressPublicId);
    else if (plan.addressLine) setAddressPublicId(null);
  }

  // An existing customer starts on their default saved address, same as checkout.
  const publishEstimate = useEffectEvent(() => {
    if (addressPublicId != null || addressLine) return;
    const preferred = customerCtx.addresses.find((a) => a.isDefault) ?? customerCtx.addresses[0];
    if (preferred) pickSavedAddress(preferred.publicId);
  });
  useEffect(() => publishEstimate(), [customerCtx]);

  const repricePreview = useEffectEvent(() => {
    if (!estimateOnly || !onEstimate) return;
    const plan = catalog.plans.find((p) => p.key === planKey)?.name;
    const meal = catalog.mealSizes.find((m) => m.id === mealSizeId)?.name;
    const freq = catalog.frequencies.find((f) => f.key === frequencyKey)?.name;
    const money = (n: number) => formatMoney(n, currency);
    const toType = coupons?.applied.filter((c) => !c.auto).map((c) => c.code) ?? [];
    const firstName = contact.fullName.trim().split(/\s+/)[0];
    const link = estimateLink(window.location.origin, { planKey, mealSizeId, frequencyKey, eatingDays, durationWeeks: Number(durationWeeks), addonSelections, codes: toType, coins: coinPreview?.used, ...(quantity && !isTrial ? { unitsPerDelivery } : {}) });
    const copyText = shownPreview
      ? estimateCopyText({ firstName, plan, meal, freq, eatingDays, durationWeeks: Number(durationWeeks), preview: shownPreview, toType, coinsUsed: coinPreview?.used, link, money, ...(quantity ? { brand: HEALTH_BRAND_NAME, meals: isTrial ? { split: [trialMeals], weekdays: startDay ? [startDay] : trialWeekdays.slice(0, 1) } : { split: unitsPerDelivery, weekdays: deliveryDays } } : {}) })
      : null;
    onEstimate({
      preview: shownPreview,
      error: shownPreview ? null : previewError,
      copyText,
      link: shownPreview ? link : null,
      coupons,
      coins: coinPreview,
      costFloor,
      maxStaffDiscount,
      costing,
      setCoins: setCoinsWanted,
      codes: couponCodes,
      apply: applyCoupon,
      remove: removeCoupon,
      applyAll: applyAllCoupons,
    });
    // Every input to the text also reprices, so the preview alone is the trigger.
  });
  useEffect(() => repricePreview(), [shownPreview, previewError, coupons, couponCodes.join(), coinPreview, costFloor, maxStaffDiscount, costing]);

  const orderFields = ["planKey", "mealSizeId", "frequencyKey", "eatingDays", "persons", "mealSlots", "durationWeeks", "startDate", "unitsPerDelivery"] as const;
  async function continueToPayment() {
    setError(null);
    if (!(await form.trigger(estimateOnly ? orderFields.filter((f) => f !== "startDate") : orderFields))) return;
    if (isTrial && !trialOpen) return setError("Trials aren't available right now");
    if (isTrial && !trialStartOk && !estimateOnly) return setError("Pick a start date on a trial day");
    if (!isTrial) {
      const err = quantity ? splitProblem : eatingDaysError(deliveryDays, eatingDays, bounds);
      if (err) return setError(err);
    }
    onContinue?.();
  }

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    if (isTrial && !trialOpen) {
      setError("Trials aren't available right now");
      return;
    }
    if (isTrial && !trialStartOk) {
      setError("Pick a start date on a trial day");
      return;
    }
    if (!isTrial) {
      const err = quantity && rules
        ? splitError(v.unitsPerDelivery ?? [], { deliveryDays: deliveryDays.length, ...rules.limits, trial: false })
        : eatingDaysError(deliveryDays, v.eatingDays, bounds);
      if (err) {
        setError(err);
        return;
      }
    }
    if (realPayments && !paymentMethodId) {
      setError("Choose a payment method");
      return;
    }
    const orderInput = buildInput(v);
    if (onReview) {
      if (!shownPreview) {
        setError("Wait for the price preview, or fix the plan so it can be priced");
        return;
      }
      onReview({ order: orderInput, preview: shownPreview });
      return;
    }
    try {
      const result = onCreate
        ? await onCreate(orderInput)
        : await unwrapAction(convertInquiry(inquiryId, orderInput));
      setCreated(result);
      setSuccessOpen(true);
      // Do not call onCreated here — closing a parent sheet would unmount this dialog.
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create order");
    }
  }, (errors) => {
    // Some fields live on another step (email on Contact, plan on Order), where their own message
    // can't be seen; name the first failing one here so Create never fails silently.
    const [field, err] = Object.entries(errors)[0] ?? [];
    if (!field) return;
    const label = FIELD_LABELS[field] ?? field;
    setError(`${label}: ${err?.message || "check this field"}${field === "email" && page ? " (go back to Contact to fix it)" : ""}`);
  });

  const missing = missingFields({ page, estimateOnly, mealSizeId, startDate, isTrial, trialStartOk, addressLine, city, postalCode, realPayments, paymentMethodId });
  const liveDraft = page === "payment" && hasSummary
    ? {
        order: buildInput({ ...(form.getValues() as OrderFormValues), persons: Number(persons), durationWeeks: Number(durationWeeks) }),
        preview: shownPreview,
      }
    : null;

  return {
    form,
    estimateOnly,
    applyPrefill,
    coinPreview,
    setCoinsWanted,
    submitting,
    error,
    preview,
    previewError,
    repInfo,
    discount,
    setDiscount,
    discountOpen,
    setDiscountOpen,
    couponInput,
    setCouponInput,
    coupons,
    couponCodes,
    removeCoupon,
    applyCoupon,
    applyAllCoupons,
    applyStaffCode,
    paymentMethods,
    paymentMethodId,
    setPaymentMethodId,
    created,
    successOpen,
    setSuccessOpen,
    customerCtx,
    renewFrom,
    deliveryOptions,
    addressPublicId,
    pickSavedAddress,
    notes,
    setNotes,
    addressTagId,
    setAddressTagId,
    dropOff,
    setDropOff,
    dropOffs,
    planKey,
    mealSizeId,
    frequencyKey,
    eatingDays,
    startDate,
    addressLine,
    city,
    postalCode,
    deliveryArea,
    deliveryFrequencies,
    bounds,
    sizeDays,
    toggleEating,
    durations,
    eligibleAddons,
    qtyFor,
    setAddonQty,
    isTrial,
    realPayments,
    trialOpen,
    multiDayTrial,
    trialFrequencyName,
    trialWeekdays,
    trialMax,
    pickedDays,
    setPickedDays,
    trialStartOk,
    minStart,
    renewalBound,
    renewalStart,
    schedule,
    rules,
    quantity,
    unitsPerDelivery,
    setMealsPerWeek,
    moveMealBetween,
    trialMeals,
    setTrialMeals,
    trialMealMin,
    trialMealMax,
    mealSchedule,
    splitProblem,
    deliveryDays,
    subtotal,
    ceiling,
    costFloor,
    maxStaffDiscount,
    costing,
    missing,
    liveDraft,
    continueToPayment,
    onSubmit,
    shownPreview,
  };
}
