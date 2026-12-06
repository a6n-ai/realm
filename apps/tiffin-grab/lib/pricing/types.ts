import type { ComputedTaxLine } from "@foundry/payments";
import type { DayOfWeek } from "../deliveries/schedule/delivery-days";
import type { DeliveryChargeCalculationResult, DeliveryChargeItemLike } from "@foundry/delivery";
import type { WaiverKind } from "@/lib/catalog/types";
import type { Ordering } from "@/db/schema/enums";

export interface PricingSelections {
  mealSizeId: string;
  // Matched against delivery_frequencies.key — not a closed enum: any active
  // catalog row (including generated custom-weekday-pattern rows) is valid.
  frequencyKey: string;
  // Weekdays the customer eats. When set, tiffins/week = eatingDays.length and the
  // frequency only decides delivery days; unset keeps the legacy frequency+weekend maths.
  eatingDays?: DayOfWeek[];
  persons: number;
  mealSlots: string[];
  includeSaturday: boolean;
  includeSunday: boolean;
  durationWeeks: number;
  startDate: string; // ISO YYYY-MM-DD; not used by pricing, carried for order creation
  /** A meal plan: meals for each delivery day, Monday-first (a trial has one entry). Absent on a plan by eating days. */
  unitsPerDelivery?: number[];
  /** Days the customer chose for a trial meal (1 through the admin max). Absent on a weekly plan. */
  trialDays?: number;
  // Add-ons picked in the wizard, with quantity. Optional — omitted/empty means
  // no add-ons, so existing callers built before add-ons existed keep working.
  addonSelections?: { key: string; qty: number }[];
  /** The place type (tag) picked for the address, optional. */
  deliveryTagId?: string | null;
  /** Picked strategies of that tag, at most one per connected set. */
  deliveryStrategyIds?: string[];
  addressTagId?: string | null;
}

export interface PricingCatalog {
  /** Set by the server from the food category. Absent means eating days, so older fixtures keep working. */
  ordering?: Ordering;
  unit?: "tiffin" | "meal";
  mealSize: { id: string; basePrice: number };
  frequency: { key: string; daysPerWeek: number };
  // Resolved rate+qty for each of selections.addonSelections, priced per tiffin
  // — buildPricingCatalog rejects any key not attached to the chosen meal
  // size's categories and clamps qty to the addon's maxQty, so by the time this
  // reaches the engine every entry is billable as-is.
  addons: { key: string; name: string; category: string; planKey?: string | null; tuAmount: number; pricePerTiffin: number; qty: number }[];
  // Already filtered to those applicable to the selections; engine sums, caps, prints.
  discounts?: { key: string; label: string; percent: number }[];
  maxDiscountPct?: number;
  deliveryCount?: number;
  // Outside the discount cap: they waive fees/tax, not the food price.
  waivers?: PricingWaiver[];
  deliveryChargeConfig?: {
    baseCharge: number;
    deliveryStrategies?: DeliveryChargeItemLike[];
    /** Delivery trips in the whole plan, for per-delivery strategy charges. */
    deliveryCount?: number;
    addressTag?: DeliveryChargeItemLike | null;
  };
}

export interface PricingLine {
  label: string;
  amount: number;
  discountKey?: string;
}

export interface PricingResult {
  lineItems: PricingLine[];
  adjustments: PricingLine[]; // resolved discount lines (positive magnitudes), subtracted from subtotal
  taxLines: ComputedTaxLine[]; // per-method tax lines applied to the post-discount base
  taxTotal: number; // sum of taxLines (rounded per line), added on top of the taxable base
  tiffinCount: number;
  /** Delivery trips over the whole plan (weekend days can ride a Friday trip). */
  deliveryCount?: number;
  perTiffinPrice: number;
  subtotal: number;
  total: number; // taxable base (subtotal − discounts, floored at 0) + taxTotal
  deliveryCharge?: DeliveryChargeCalculationResult;
}

// Coupon rows deferred until staff verifies payment. Stored on the order's
// pricing_snapshot so verifyPayment can redeem without trusting the client.
export type PendingRedemption = {
  couponPublicId: string;
  code: string;
  amount: number;
  // Acting staff public_id when a rep applied the discount; null for customer codes.
  redeemedByPublicId: string | null;
};

// Immutable receipt written onto orders.pricing_snapshot at create time.
export type OrderPricingSnapshot = PricingResult & {
  paymentMethodId: string;
  /** Province whose rates produced taxLines, so a receipt can be audited later.
   *  null when the delivery address yielded no province (then taxLines is []). */
  taxProvince?: string | null;
  /** Where taxLines came from; calculationId ties the payment to a Stripe Tax calculation. */
  tax?: { source: "stripe" | "fallback"; calculationId: string | null; expiresAt: number | null };
  /** Template of the plan's category; kept so old snapshots still read. */
  planType?: string;
  /** The plan's food category key. Absent on snapshots written before categories; read `foodCategory ?? planType`. */
  foodCategory?: string;
  /** Running total of mid-plan add-ons actually applied to this snapshot (written with the snapshot change).
   *  Analytics subtracts it to recover the plan payment's own quote; absent on orders applied before it existed. */
  appliedAddons?: { addonSubtotal: number; taxTotal: number; amountDue: number };
  // Staff replaced a custom meal's computed per-TU base price (actor = staff public id).
  // computed is null when a category had no custom-meal pricing at order time.
  basePriceOverride?: { amount: number; computed: number | null; byPublicId: string | null };
  // Present only when payment is awaiting verification — cleared after redeem-on-verify.
  pendingRedemptions?: PendingRedemption[];
  // Coin spend quoted at checkout but not yet committed — deferred settlement
  // methods park it here; verifyPayment commits it, same as pendingRedemptions.
  pendingCoinRedemption?: { coins: number; amount: number };
  // Set on orders imported from WordPress: where WordPress left off.
  wordpress?: {
    orderId: number;
    mergedOrderIds: number[];
    lastDeliveredDate: string | null;
    deliveredCount: number;
    refreshedOn: string;
  };
};

export interface PricingWaiver {
  key: string;
  /** Customer-facing line label; blank falls back to a generic one. */
  name?: string;
  kind: WaiverKind;
  /** Strategy publicId for waiver_strategy, else null. */
  strategyId: string | null;
  percent: number;
}
