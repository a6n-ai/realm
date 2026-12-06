import { isWeekend, parseIsoDateUtc } from "@foundry/commons";
import type { PlanType } from "@/db/schema/enums";
import type { CatalogAddon } from "@/lib/catalog/types";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { CreateOrderInput } from "@/lib/orders/create-order";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import type { OrderFormValues } from "./order-schema";
import type { RepCouponInfo } from "./actions";
import { isWeekendDay, utcIso } from "@foundry/commons/util/dates";
import type { PricingResult } from "@/lib/pricing";
import { quoteLinkQuery } from "@/lib/wizard/selections";
import type { CategoryRules } from "@/lib/catalog/category-rules";
import { evenSplit, splitError, splitLabel, unitCount, weeklyUnitsOf } from "@/lib/orders/ordering";
import { nextTrialStart } from "@/lib/trial/schedule";


export type Catalog = {
  foodCategories?: CategoryRules[];
  plans: { key: string; name: string; planType?: PlanType; foodCategory?: string }[];
  mealSizes: { id: string; name: string; diet: string; trial?: boolean; servesWeekends?: boolean; allowedDays?: DayOfWeek[] | null; addons?: CatalogAddon[] }[];
  frequencies: { key: string; name: string; foodCategory: string; weekdays?: string[] | null; savePct?: number; tiered?: boolean }[];
  minTiffinsPerWeek?: number;
  timezone?: string;
  /** App-settings cutoff hour: a day whose cutoff has passed can't be a start date. */
  cutoffHour?: number;
  maxTiffinsPerWeek?: number;
  durations: { weeks: number; savePct?: number; savePctByCategory?: Record<string, number> }[];
};

/** The rules of the category a plan sits in; null for an unknown plan or category, which callers treat as Indian. */
export function planRules<C extends Pick<CategoryRules, "key" | "ordering">>(
  catalog: { plans: { key: string; foodCategory?: string }[]; foodCategories?: C[] },
  planKey: string,
): C | null {
  const category = catalog.plans.find((p) => p.key === planKey)?.foodCategory;
  return (category && catalog.foodCategories?.find((c) => c.key === category)) || null;
}

/** Monday-first split that fits the delivery days and the weekly limits: a valid one is kept, any other is refit from its total. */
export function fitSplit(
  split: readonly number[] | undefined,
  deliveryWeekdays: readonly DayOfWeek[],
  rules: Pick<CategoryRules, "limits" | "weekStartDay">,
): number[] {
  if (!deliveryWeekdays.length) return [];
  const { limits } = rules;
  if (split && splitError(split, { deliveryDays: deliveryWeekdays.length, ...limits, trial: false }) === null) return [...split];
  const total = weeklyUnitsOf(split ?? null) || limits.min;
  const floor = Math.max(limits.min, deliveryWeekdays.length);
  return evenSplit(Math.min(Math.max(total, floor), limits.max), deliveryWeekdays, rules.weekStartDay);
}

export function moveMeal(split: readonly number[], from: number, to: number): number[] {
  if (from === to || (split[from] ?? 0) <= 1) return [...split];
  return split.map((n, i) => (i === from ? n - 1 : i === to ? n + 1 : n));
}

export function startDayOk(
  day: DayOfWeek,
  o: { quantity: boolean; trial: boolean; trialWeekdays: readonly DayOfWeek[]; deliveryWeekdays: readonly DayOfWeek[] },
): boolean {
  if (o.trial) return o.trialWeekdays.includes(day);
  if (o.quantity) return o.deliveryWeekdays.includes(day);
  return !isWeekendDay(day);
}

export function renewalStartDay(renewFrom: string, o: { quantity: boolean; deliveryWeekdays: readonly DayOfWeek[] }): string {
  return o.quantity ? (nextTrialStart(renewFrom, o.deliveryWeekdays) ?? renewFrom) : firstWeekdayOnOrAfter(renewFrom);
}

export function firstWeekdayOnOrAfter(iso: string): string {
  const d = parseIsoDateUtc(iso);
  while (isWeekend(d)) d.setUTCDate(d.getUTCDate() + 1);
  return utcIso(d);
}

/** A meal trial's `maxDays` counts meals: no day picker, a stepper from mealMin to mealMax. */
export function trialMode(quantity: boolean, maxDays: number | null, minUnits: number | null): { multiDay: boolean; mealMin: number; mealMax: number } {
  return { multiDay: !quantity && (maxDays ?? 0) > 1, mealMin: minUnits ?? 1, mealMax: maxDays ?? 0 };
}

/** Trials and meal plans never carry add-ons; the server drops them, so the form must not offer them. */
export function eligibleAddonsFor(size: { addons?: CatalogAddon[] } | undefined, o: { trial: boolean; quantity: boolean }): CatalogAddon[] {
  return o.trial || o.quantity ? [] : (size?.addons ?? []);
}

/** What a flip of the picked plan's ordering drops. Going back to days keeps add-ons: a renewal prefill sets them with the plan. */
export function orderingFlipDrops(toQuantity: boolean): { addons: boolean; split: boolean } {
  return { addons: toQuantity, split: !toQuantity };
}

export function previewKey(o: { unitsPerDelivery?: readonly number[]; trialMeals?: number }): string {
  return `${(o.unitsPerDelivery ?? []).join()}|${o.trialMeals ?? ""}`;
}

export const multiDayTrialPicks = (picked: readonly string[], weekdays: readonly string[], max: number) => (max > 1 && picked.length ? picked : weekdays);

export type OrderInputCtx = {
  mealSizes: Catalog["mealSizes"];
  trialFrequencyKey?: string;
  trialPicks: readonly string[];
  contact: { fullName: string; phone: string };
  notes: string;
  addressTagId: string | null;
  dropOff: DropOffValue;
  addressPublicId: string | null;
  realPayments: boolean;
  paymentMethodId: string | null;
  couponCodes: string[];
  repInfo: RepCouponInfo | null;
  discount: number;
  /** Wallet coins to spend (a count). createOrder re-checks the balance and caps; 0 sends none. */
  coins?: number;
  /** The picked plan's category orders by quantity: the form sends a meal split or a meal count, not eating days. */
  quantity?: boolean;
  trialMeals?: number;
};

export function buildOrderInput(v: OrderFormValues, ctx: OrderInputCtx): CreateOrderInput {
  const { trialPicks, contact } = ctx;
  const trial = ctx.mealSizes.find((m) => m.id === v.mealSizeId)?.trial === true;
  const selections: CreateOrderInput["selections"] = ctx.quantity
    ? {
        mealSizeId: v.mealSizeId,
        frequencyKey: trial ? (ctx.trialFrequencyKey ?? v.frequencyKey) : v.frequencyKey,
        eatingDays: [],
        persons: 1,
        mealSlots: v.mealSlots,
        includeSaturday: false,
        includeSunday: false,
        durationWeeks: v.durationWeeks,
        startDate: v.startDate,
        addonSelections: [],
        ...(trial ? { trialDays: ctx.trialMeals } : { unitsPerDelivery: v.unitsPerDelivery }),
        addressTagId: ctx.addressTagId,
        deliveryTagId: ctx.dropOff.tagId,
        deliveryStrategyIds: ctx.dropOff.strategyIds,
      }
    : {
      mealSizeId: v.mealSizeId,
      // A trial rides the frequency from Trial settings.
      frequencyKey: trial ? (ctx.trialFrequencyKey ?? v.frequencyKey) : v.frequencyKey,
      eatingDays: (trial ? trialPicks : v.eatingDays) as DayOfWeek[],
      persons: v.persons,
      mealSlots: v.mealSlots,
      includeSaturday: trial ? false : v.eatingDays.includes("sat"),
      includeSunday: trial ? false : v.eatingDays.includes("sun"),
      durationWeeks: v.durationWeeks,
      startDate: v.startDate,
      addonSelections: trial ? [] : (v.addonSelections ?? []),
      ...(trial ? { trialDays: trialPicks.length } : {}),
      addressTagId: ctx.addressTagId,
      deliveryTagId: ctx.dropOff.tagId,
      deliveryStrategyIds: ctx.dropOff.strategyIds,
    };
  return {
    planKey: v.planKey,
    selections,
    addressPublicId: ctx.addressPublicId ?? undefined,
    contact: {
      fullName: contact.fullName,
      phone: v.phone,
      email: v.email,
      addressLine: v.addressLine,
      city: v.city,
      postalCode: v.postalCode,
      deliveryInstructions: ctx.notes.trim() || null,
    },
    paymentMethodId: ctx.realPayments ? ctx.paymentMethodId : null,
    couponCodes: ctx.couponCodes,
    repCoupon: ctx.repInfo?.available && ctx.discount > 0
      ? { code: ctx.repInfo.code, requestedAmount: ctx.discount }
      : undefined,
    ...(ctx.coins && ctx.coins > 0 ? { coins: ctx.coins } : {}),
  };
}

export function missingFields(s: {
  page?: "order" | "payment";
  estimateOnly: boolean;
  mealSizeId: string;
  startDate: string;
  isTrial: boolean;
  trialStartOk: boolean;
  addressLine?: string;
  city?: string;
  postalCode?: string;
  realPayments: boolean;
  paymentMethodId: string | null;
}): string[] {
  const orderMissing = [
    !s.mealSizeId && "meal size",
    !s.estimateOnly && !s.startDate && "start date",
    !s.estimateOnly && s.isTrial && !!s.startDate && !s.trialStartOk && "a start date on a trial day",
  ];
  const paymentMissing = [
    !s.addressLine && "address",
    !s.city && "city",
    !s.postalCode && "postal code",
    s.realPayments && !s.paymentMethodId && "payment method",
  ];
  return (s.page === "order" || s.estimateOnly ? orderMissing : [...orderMissing, ...paymentMissing]).filter(Boolean) as string[];
}

/** Opens the customer's subscribe stepper on these picks, codes ready at checkout (see selectionsFromQuote). */
export function estimateLink(origin: string, s: Parameters<typeof quoteLinkQuery>[0] & { unitsPerDelivery?: number[] }): string {
  const split = s.unitsPerDelivery?.length ? `&u=${s.unitsPerDelivery.join(",")}` : "";
  return `${origin}/subscribe?${quoteLinkQuery(s)}${split}`;
}

/** A WhatsApp-ready quote (*bold* renders there): what to pick on the website, the codes to type at checkout, and the exact total they will see. */
export function estimateCopyText(o: {
  firstName?: string;
  plan?: string;
  meal?: string;
  freq?: string;
  eatingDays: string[];
  durationWeeks: number;
  preview: PricingResult;
  toType: string[];
  coinsUsed?: number;
  link: string;
  money: (n: number) => string;
  meals?: { split: number[]; weekdays: DayOfWeek[] };
}): string {
  const { preview, toType, money } = o;
  const days = o.eatingDays.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(", ");
  const weeks = `${o.durationWeeks} ${Number(o.durationWeeks) === 1 ? "week" : "weeks"}`;
  return [
    `Hi${o.firstName ? ` ${o.firstName}` : ""}! Here is your TiffinGrab estimate:`,
    "",
    `*Meal:* ${[o.plan, o.meal].filter(Boolean).join(" · ")}`,
    o.meals
      ? `*Delivery:* ${o.freq ?? ""} (${splitLabel(o.meals.split, o.meals.weekdays)})`
      : `*Delivery:* ${o.freq ?? ""}${days ? ` (eating ${days})` : ""}`,
    `*Duration:* ${weeks} · ${o.meals ? unitCount(preview.tiffinCount, "meal") : `${preview.tiffinCount} ${preview.tiffinCount === 1 ? "tiffin" : "tiffins"}`}`,
    "",
    ...preview.lineItems.map((li) => `${li.label}: ${money(li.amount)}`),
    ...preview.adjustments.map((d) => `${d.label}: -${money(d.amount)}`),
    ...(preview.taxLines ?? []).map((t) => `${t.name} (${t.ratePct}%): ${money(t.amount)}`),
    `*Total: ${money(preview.total)}*`,
    ...(toType.length
      // One code per line in monospace, so it can be long-pressed and copied on its own.
      ? ["", `*Coupon code${toType.length > 1 ? "s" : ""} to enter at checkout:*`, ...toType.map((c) => "```" + c + "```")]
      : []),
    ...(o.coinsUsed ? ["", `*Coins to use at checkout:* ${o.coinsUsed}`] : []),
    "",
    `Order here: ${o.link}`,
  ].join("\n");
}
