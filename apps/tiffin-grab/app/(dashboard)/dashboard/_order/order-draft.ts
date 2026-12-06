import { isWeekend, parseIsoDateUtc } from "@foundry/commons";
import type { PlanType } from "@/db/schema/enums";
import type { CatalogAddon } from "@/lib/catalog/types";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { CreateOrderInput } from "@/lib/orders/create-order";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import type { OrderFormValues } from "./order-schema";
import type { RepCouponInfo } from "./actions";
import { utcIso } from "@foundry/commons/util/dates";
import type { PricingResult } from "@/lib/pricing";
import { quoteLinkQuery } from "@/lib/wizard/selections";


export type Catalog = {
  foodCategories?: { key: string; template: PlanType }[];
  plans: { key: string; name: string; planType?: PlanType; foodCategory?: string }[];
  mealSizes: { id: string; name: string; diet: string; trial?: boolean; servesWeekends?: boolean; allowedDays?: DayOfWeek[] | null; addons?: CatalogAddon[] }[];
  frequencies: { key: string; name: string; foodCategory: string; weekdays?: string[] | null; savePct?: number; tiered?: boolean }[];
  minTiffinsPerWeek?: number;
  timezone?: string;
  /** App-settings cutoff hour: a day whose cutoff has passed can't be a start date. */
  cutoffHour?: number;
  maxTiffinsPerWeek?: number;
  durations: { weeks: number; savePct?: number }[];
};

export function firstWeekdayOnOrAfter(iso: string): string {
  const d = parseIsoDateUtc(iso);
  while (isWeekend(d)) d.setUTCDate(d.getUTCDate() + 1);
  return utcIso(d);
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
};

export function buildOrderInput(v: OrderFormValues, ctx: OrderInputCtx): CreateOrderInput {
  const { trialPicks, contact } = ctx;
  const trial = ctx.mealSizes.find((m) => m.id === v.mealSizeId)?.trial === true;
  return {
    planKey: v.planKey,
    selections: {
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
    },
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
export function estimateLink(origin: string, s: Parameters<typeof quoteLinkQuery>[0]): string {
  return `${origin}/subscribe?${quoteLinkQuery(s)}`;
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
}): string {
  const { preview, toType, money } = o;
  const days = o.eatingDays.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(", ");
  return [
    `Hi${o.firstName ? ` ${o.firstName}` : ""}! Here is your TiffinGrab estimate:`,
    "",
    `*Meal:* ${[o.plan, o.meal].filter(Boolean).join(" · ")}`,
    `*Delivery:* ${o.freq ?? ""}${days ? ` (eating ${days})` : ""}`,
    `*Duration:* ${o.durationWeeks} ${Number(o.durationWeeks) === 1 ? "week" : "weeks"} · ${preview.tiffinCount} ${preview.tiffinCount === 1 ? "tiffin" : "tiffins"}`,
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
