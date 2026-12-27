import type { PricingSelections } from "@/lib/pricing";
import type { Utm } from "@/lib/utm";

import { enabledMethods, findMethod } from "@foundry/payments";
import { formatMoney, generateCode, ValidationError } from "@foundry/commons";
import { round2 } from "@foundry/commons/util/money";
import { makePublicId } from "@foundry/database";
import { eq, sql as drizzleSql } from "drizzle-orm";
import type { Country } from "react-phone-number-input";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DiscountPolicy } from "@/db/schema/types";
import { paymentMethod } from "@/db/d1/schema/orders";
import { STYLE_OPTION_MESSAGE, styleOptionFits } from "@/lib/catalog/meal-styles";
import { deliveryOptionFits } from "@/lib/catalog/plan-type";
import { categoryRules } from "@/lib/catalog/category-rules";
import { parseCanadianPostalCode } from "@/lib/catalog/postal";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { redeemCoupon } from "@/lib/coupons/coupon-redeem.d1";
import { createCouponPricing, type BestCouponsResult, type D1Coupon } from "@/lib/coupons/coupon-pricing.d1";
import { applyDiscountLaneWith } from "@/lib/coupons/discount-lane-core";
import { eatingDaysError, orderDeliveryDays, planDaysError, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { resolveDropOff, setAddressDropOff } from "@/lib/deliveries/address-drop-off.d1";
import { materializeDeliveries, plannedDeliveryRows } from "@/lib/deliveries/calendar/materialize";
import { applyHolidaysToOrder } from "@/lib/deliveries/calendar/holiday-apply";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { frequencyStartDays, validateStartDate } from "@/lib/dates/start-date";
import { orderToday } from "@/lib/dates/order-today";
import { DeliveryOptionCategoryError } from "@/lib/errors";
import { countsWithAddons } from "@/lib/menu/composition-counts";
import { categoryCountsFromItems } from "@/lib/menu/pick-size";
import { orderBrand, orderTemplateVars } from "@/lib/notifications/events";
import { plannedMealDeliveries } from "@/lib/orders/ordering";
import { buildPricingCatalog } from "@/lib/pricing/build-catalog";
import { postCatalogSubtotal } from "@/lib/pricing/discounts";
import { priceSubscription } from "@/lib/pricing/engine";
import type { OrderPricingSnapshot, PricingLine } from "@/lib/pricing/types";
import { isCustomerRole } from "@/lib/roles";
import { parseCustomerContact } from "@/lib/services/contact";
import { createAddressServiceD1, type AddressDeps } from "@/lib/services/addresses.d1";
import { matchCustomerAccounts, provisionCustomerByPhone } from "@/lib/services/customers.d1";
import { STAFF_ACCOUNT_MESSAGE } from "@/lib/services/customer-messages";
import type { QuoteTrialFn } from "@/lib/trial/quote-core";
import { balance, coinBalanceAtLeast, coinSpendAssert, coinSpendSql, COIN_HOLD_TTL_MS, quoteCoinRedemption, reverseCoinRedemption } from "@/lib/wallet/wallet.d1";
import { priceWithTaxUsing, type TaxDeps } from "@/lib/tax/checkout-taxes-core";
import { coinQuote, type CoinConfig } from "./coin-quote";
import { CAPTURED } from "@/lib/payments/status";
import { WP_PREFIX } from "./wordpress-import";
import { assertStartable } from "./order-window.d1";
import { withLease } from "./order-lock.d1";


type Sql = { sql: string; params: unknown[] };
type Stmt = Sql | { toSQL(): Sql };
type Notice = { event: "order_created" | "wallet_redeemed"; recipientId: string; title: string; body: string; href: string; data: Record<string, unknown>; dedupeKey: string };
type PaymentConfig = Parameters<typeof enabledMethods>[0];
type PaymentMethodValue = (typeof paymentMethod.enumValues)[number];

/** What createOrder needs from services that read settings or call out; the caller supplies each. */
export type CreateOrderDeps = {
  loadSnapshot(orgId: string | null): Promise<CatalogSnapshot>;
  findZone<Z extends { postalPrefixes: string[] }>(zones: Z[], at: { postalCode: string; lat?: number | null; lng?: number | null; address?: string | null }, orgId: string | null): Promise<Z | null>;
  settings(): Promise<{ defaultCountry: Country; currency: string }>;
  paymentConfig(): Promise<PaymentConfig>;
  production: boolean;
  coinConfig(currency: string): Promise<CoinConfig>;
  discountPolicy(): Promise<DiscountPolicy>;
  tax: TaxDeps;
  /** The owner a new order lands with when the inquiry names none: the staff member placing it, else the pool. */
  defaultOwner(actorId: string | null): Promise<string | null>;
  organizationId(): Promise<string | null>;
  /** Reads trial settings and the request's client, so it is wired per database. */
  quoteTrial: QuoteTrialFn;
  cleanDraftPicks(raw: unknown, ctx: { planId: string; mealSizeId: string }, deliveries: ReturnType<typeof plannedMealDeliveries>): Promise<{ delivery: number; dishId: string; quantity: number }[] | null>;
  calendar: CalendarDeps;
  addresses: AddressDeps;
  /** Customer notices ride the order's own batch, so an order never lands without its notice or the reverse. */
  notices(n: Notice): Stmt[] | Promise<Stmt[]>;
  /** First-order referral and earn-back coins, for an order that is paid on creation (the no-rail path). */
  awards(db: Db, order: typeof s.orders.$inferSelect): Promise<void>;
  replaceOlderUnpaid(userId: string, orderId: string): Promise<void>;
  recordPurchase(a: { orderId: string; userId: string; inquiryId?: string; contact: { fullName: string; email: string; phone: string }; kind: "trial" | "plan"; source: "manual" | "website" }): Promise<void>;
  metaPurchase(paymentId: string): void;
  log: { error(o: object, msg: string): void };
  now?(): number;
};

const STRIPE_ORDER_TTL_MS = 48 * 3600_000;
const STRIPE_STAFF_ORDER_TTL_MS = 7 * 24 * 3600_000;
const newOrderId = makePublicId("ord");
const newPaymentId = makePublicId("pay");
const sqlOf = (q: Stmt): Sql => ("toSQL" in q ? q.toSQL() : q);

/** One atomic batch. A statement that raises (the coin guard's overflow) aborts everything before it. */
async function commit(db: Db, stmts: Stmt[]): Promise<void> {
  const d1 = (db as unknown as { $client: { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<unknown> } }).$client;
  await d1.batch(stmts.map(sqlOf).map((q) => d1.prepare(q.sql).bind(...q.params)));
}
const isOverflow = (e: unknown) => /overflow/i.test(String((e as Error)?.message ?? e)) || /overflow/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ""));

export type CreatedOrder = { deploymentId: string; publicId: string; paymentPublicId: string };

/**
 * The single order-creation path, on D1. Pricing, tax, coupons and the coin quote are reads and run first. The customer and the
 * address are idempotent small commits. Then, under the customer's plan lease (the one starting a paid card order takes), the
 * overlap check and ONE atomic batch: order, add-ons, payment, ledger credit, the coin debit (guarded: an overdrawn wallet aborts the
 * whole batch) and the activity. Deliveries are written after, from the committed order; a crash between leaves an active order
 * with no deliveries, which repairMissingSchedules (lib/deliveries/calendar/repair) repairs.
 */
export async function createOrderD1(
  db: Db,
  deps: CreateOrderDeps,
  input: Omit<CreateOrderInput, "currentOwner"> & { currentOwner?: string | null },
  opts: Omit<CreateOrderOptions, "inquiryId"> & { inquiryId?: string } = {},
): Promise<CreatedOrder> {
  const { actorId = null, ownerUserId = null, orgId = null, allowCustomMeal = false, staffCreated = false, basePriceOverride, metaAttribution = null, metaPurchaseEligible = true } = opts;
  const now = deps.now?.() ?? Date.now();
  const snapshot = await deps.loadSnapshot(orgId);

  const plan = snapshot.plans.find((p) => p.key === input.planKey);
  if (!plan) throw new ValidationError("Invalid plan");
  const mealSize = snapshot.mealSizes.find((m) => m.publicId === input.selections.mealSizeId);
  if (!mealSize) throw new ValidationError("Invalid meal size");
  const startBase = orderToday(snapshot, plan.foodCategory, now);
  if (snapshot.plans.find((p) => p.key === mealSize.planKey)?.foodCategory !== plan.foodCategory) throw new ValidationError("This meal size isn't part of that plan");
  // Custom meals are staff-only, renewals included: their price is set by staff per customer.
  if (mealSize.custom && !allowCustomMeal) throw new ValidationError("This meal isn't available. Please choose a plan.");
  if (basePriceOverride != null) {
    if (!mealSize.custom) throw new ValidationError("A price override is for custom meals only");
    if (!Number.isFinite(basePriceOverride) || basePriceOverride <= 0 || basePriceOverride > 1000) throw new ValidationError("Override must be between 0 and 1000");
  }
  // Order counts and slots come from the meal size's own server-loaded items, never from the client-submitted selections.
  const categoryCounts = categoryCountsFromItems(mealSize.items);
  const mealSlots = Object.keys(categoryCounts);
  if (mealSlots.length === 0) throw new ValidationError("At least one category is required");
  const rules = categoryRules(snapshot, plan.foodCategory);
  const quantity = rules.ordering === "quantity";
  // A meal plan is for one person and has no eating days or weekend flags, whatever the caller sent.
  let selections = input.selections;
  if (quantity) selections = { ...selections, persons: 1, eatingDays: undefined, includeSaturday: false, includeSunday: false };
  else if (selections.dishPicks !== undefined) throw new ValidationError("A plan by eating days has no dish quantities");
  const trial = mealSize.trial ? await deps.quoteTrial(snapshot, selections, startBase) : null;
  if (!mealSize.trial && selections.trialDays != null) throw new ValidationError("Only a trial meal has a day count");
  if (trial) {
    selections = {
      ...selections,
      frequencyKey: trial.frequencyKey,
      eatingDays: quantity ? undefined : trial.eatingDays,
      ...(trial.unitsPerDelivery ? { unitsPerDelivery: trial.unitsPerDelivery } : {}),
      durationWeeks: trial.durationWeeks,
      includeSaturday: false,
      includeSunday: false,
      addonSelections: [],
      trialDays: trial.length,
    };
  } else {
    const startFrequency = snapshot.frequencies.find((f) => f.key === selections.frequencyKey);
    if (!startFrequency) throw new ValidationError("Invalid delivery frequency");
    validateStartDate(selections.startDate, frequencyStartDays(startFrequency), startBase);
  }
  const frequency = snapshot.frequencies.find((f) => f.key === selections.frequencyKey);
  if (!frequency) throw new ValidationError("Invalid delivery frequency");
  if (!deliveryOptionFits(frequency.foodCategory, plan.foodCategory)) throw new DeliveryOptionCategoryError();
  if (!trial && !styleOptionFits(frequency, mealSize)) throw new ValidationError(STYLE_OPTION_MESSAGE);
  const frequencyDays = orderDeliveryDays({ frequencyKey: frequency.key, weekdays: frequency.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });
  if (!trial && !quantity && selections.eatingDays) {
    const err = eatingDaysError(frequencyDays, selections.eatingDays, rules.limits);
    if (err) throw new ValidationError(err);
  }
  const daysErr = quantity ? null : planDaysError({
    eatingDays: selections.eatingDays ?? [],
    includeSaturday: selections.includeSaturday,
    includeSunday: selections.includeSunday,
    frequencyWeekdays: (frequency.weekdays ?? null) as DayOfWeek[] | null,
    servesWeekends: mealSize.servesWeekends,
    allowed: mealSize.allowedDays,
    trial: trial != null,
  });
  if (daysErr) throw new ValidationError(daysErr);
  // An override prices a custom size whose categories have no custom-meal pricing yet.
  const computedBase = mealSize.priceable ? mealSize.basePrice : null;
  const pricingSource = basePriceOverride != null && !mealSize.priceable
    ? { ...snapshot, mealSizes: snapshot.mealSizes.map((m) => (m === mealSize ? { ...m, priceable: true } : m)) }
    : snapshot;
  const pricingCatalog = trial ? trial.catalog : buildPricingCatalog(pricingSource, selections);
  if (basePriceOverride != null) pricingCatalog.mealSize = { ...pricingCatalog.mealSize, basePrice: round2(basePriceOverride) };
  const basePricing = priceSubscription(trial ? trial.pricingSelections : selections, pricingCatalog);
  // Checkout dish choices are untrusted: checked here, before anything is written.
  const draftDishPicks = quantity
    ? await deps.cleanDraftPicks(
        selections.dishPicks,
        { planId: plan.publicId, mealSizeId: mealSize.publicId },
        plannedMealDeliveries({ startDate: selections.startDate, durationWeeks: selections.durationWeeks, unitsPerDelivery: selections.unitsPerDelivery ?? [], trial: trial != null }, frequencyDays),
      )
    : null;
  // Before the zone lookup: a bare prefix ("M8") would otherwise match a zone.
  let contact = { ...input.contact, postalCode: parseCanadianPostalCode(input.contact.postalCode) };
  let zoneRow = await deps.findZone(snapshot.zones, contact, orgId);

  const settings = await deps.settings();
  const { phone, email } = parseCustomerContact(contact, settings.defaultCountry);
  const deploymentId = generateCode("SUB", 6);

  // Simulated (instant-paid) is a local-testing path only, and only when no rail is enabled: otherwise a client that lost its method
  // list would get a free, already-paid order. A real id must be enabled and map to the enum.
  const paymentCfg = await deps.paymentConfig();
  const requestedMethodId = input.paymentMethodId?.trim() || null;
  const useSimulated = enabledMethods(paymentCfg).length === 0;
  if (useSimulated && deps.production) throw new ValidationError("Payments aren't set up yet. Please contact admin.");
  if (!useSimulated && (!requestedMethodId || requestedMethodId === "simulated")) throw new ValidationError("Choose a payment method");
  let paymentMethodId = "simulated";
  let methodTaxes: { name: string; ratePct: number }[] = [];
  if (!useSimulated) {
    const method = findMethod(paymentCfg, requestedMethodId!);
    if (!method || !method.enabled) throw new ValidationError("That payment method is not available");
    if (!paymentMethod.enumValues.includes(method.id as PaymentMethodValue)) throw new ValidationError(`Unknown payment method: ${method.id}`);
    paymentMethodId = method.id;
    methodTaxes = method.taxes;
  }
  const deferSettlement = paymentMethodId !== "simulated";
  const defaultOwnerId = input.currentOwner ?? (await deps.defaultOwner(actorId));

  // Every account match is scoped to role "user": a staff account must never own an order.
  let userId: string | null = ownerUserId;
  if (userId) {
    const [owner] = await db.select({ role: s.users.role }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (owner && !isCustomerRole(owner.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
  } else {
    // A returning customer who types a second number would miss the phone match and die on the email-unique check, so match both.
    const matches = await matchCustomerAccounts(db, phone, email);
    // Two rows: the number is one customer's and the address another's. Picking either would bill a stranger, so stop. The message
    // names nobody: guests reach this too.
    if (matches.length > 1) throw new ValidationError("This phone number is saved on a different account than this email. Use the phone number on that account, or a different one.");
    userId = matches[0] ?? null;
  }
  userId ??= await provisionCustomerByPhone(db, { fullName: contact.fullName, phone, email, addressLine: contact.addressLine, city: contact.city, postalCode: contact.postalCode }, actorId);

  const book = createAddressServiceD1(db, deps.addresses);
  const scope = { userId, orgId };
  const savedAddress = input.addressPublicId
    ? await book.getRow(scope, input.addressPublicId)
    : await book.create(scope, contact, { ifExists: "reuse", coords: contact.lat != null && contact.lng != null ? { lat: contact.lat, lng: contact.lng } : null });
  if (input.addressPublicId) {
    const movedPostal = savedAddress.postalCode !== contact.postalCode;
    contact = {
      ...contact,
      fullName: savedAddress.fullName ?? contact.fullName,
      addressLine: savedAddress.addressLine,
      addressUnit: savedAddress.addressUnit,
      city: savedAddress.city,
      postalCode: savedAddress.postalCode,
      // Notes typed for this plan win; callers that send none (renewals) keep the address's.
      deliveryInstructions: contact.deliveryInstructions !== undefined ? contact.deliveryInstructions : savedAddress.deliveryInstructions,
      lat: savedAddress.lat == null ? null : Number(savedAddress.lat),
      lng: savedAddress.lng == null ? null : Number(savedAddress.lng),
    };
    if (movedPostal) zoneRow = await deps.findZone(snapshot.zones, contact, orgId);
  }
  const organizationId = await deps.organizationId();

  // Coupons and coins apply AFTER catalog discounts (the engine adds those itself), so every base below is the post-catalog subtotal;
  // `adjustments` holds coupon and coin lines only. The client never sets an amount.
  const postCatalog = postCatalogSubtotal(basePricing.subtotal, basePricing.adjustments);
  const adjustments: PricingLine[] = [];
  const redemptions: { coupon: D1Coupon; amount: number; redeemedBy: string | null }[] = [];
  const coupons = createCouponPricing(db, { discountPolicy: deps.discountPolicy, now: deps.now });
  // An explicitly entered code that is invalid fails the order with the reason; auto-apply coupons never do.
  const lane = await applyDiscountLaneWith<string, D1Coupon, BestCouponsResult>(coupons, {
    postCatalog, foodCategory: plan.foodCategory, userId, paymentMethodId,
    manualCode: input.couponCode, manualCodes: input.couponCodes,
    rep: input.repCoupon ? { code: input.repCoupon.code, requestedAmount: input.repCoupon.requestedAmount, actorId } : undefined,
    strict: true,
  });
  adjustments.push(...lane.lines);
  for (const r of lane.applied) redemptions.push({ coupon: r.coupon, amount: r.amount, redeemedBy: actorId });
  if (lane.rep && input.repCoupon) {
    // The same predicate validateRepCoupon looked the code up with, and no row is a refusal: a discount never goes unrecorded.
    const [rc] = await db.select().from(s.coupons).where(drizzleSql`upper(${s.coupons.code}) = ${input.repCoupon.code.trim().toUpperCase()}`).limit(1);
    if (!rc) throw new ValidationError("That rep coupon is no longer valid");
    redemptions.push({ coupon: rc, amount: lane.rep.amount, redeemedBy: actorId });
  }

  // Coins are a discount like any other, resolved server-side against the remaining subtotal and capped against the PRE-TAX
  // subtotal (the total is not known yet, and a discount should not erase tax). The balance is read now and guarded again inside the
  // order batch, so two orders can never spend the same coins.
  let coinRedemption: { coinsSpent: number; currencyValue: number } | null = null;
  let quotedBalance = 0;
  if (input.coins && input.coins > 0) {
    const remaining = Math.max(0, round2(postCatalog - adjustments.reduce((sum, a) => sum + a.amount, 0)));
    if (remaining > 0) {
      const cfg = await deps.coinConfig(settings.currency);
      const walletBalance = await balance(db, userId, now);
      quotedBalance = walletBalance;
      const { rate, maxRedeemPctOfBalance: maxRedeemPct, pctCap, walletPctCap, cap: quote } = coinQuote(cfg, { balance: walletBalance, postCatalog, remaining });
      // Refuse only when the share-of-balance limit is what binds; a count over it that the order would not use anyway still clamps below.
      if (input.coins > quote.maxCoins && quote.limitedBy === "wallet_pct") {
        throw new ValidationError(`You can use up to ${maxRedeemPct}% of the coins at once, ${quote.maxCoins} on this order. Check the price again.`);
      }
      coinRedemption = await quoteCoinRedemption(db, { userId, coins: Math.min(input.coins, walletPctCap), rate, cap: Math.min(remaining, pctCap) });
      if (coinRedemption.currencyValue > 0) adjustments.push({ label: `Coins (${coinRedemption.coinsSpent})`, amount: coinRedemption.currencyValue });
    }
  }
  const coins = coinRedemption && coinRedemption.currencyValue > 0 ? coinRedemption : null;

  const { pricing, taxProvince, tax } = await priceWithTaxUsing(deps.tax, {
    selections,
    catalog: pricingCatalog,
    adjustments,
    address: { line1: contact.addressLine, city: contact.city, postalCode: contact.postalCode },
    methodTaxes,
    reference: `order:${now}`,
    cache: false,
  });

  // The immutable receipt. For deferred settlement the redemptions ride along until payment is verified, then redeem and clear.
  const pricingSnapshot: OrderPricingSnapshot = {
    ...pricing,
    paymentMethodId,
    taxProvince,
    tax,
    planType: plan.planType,
    foodCategory: plan.foodCategory,
    ...(basePriceOverride != null ? { basePriceOverride: { amount: pricingCatalog.mealSize.basePrice, computed: computedBase, byPublicId: actorId } } : {}),
    ...(deferSettlement && redemptions.length
      ? { pendingRedemptions: redemptions.map((r) => ({ couponPublicId: r.coupon.id, code: r.coupon.code, amount: r.amount, redeemedByPublicId: r.redeemedBy })) }
      : {}),
    // Gated on currencyValue, not coinsSpent: at a sub-cent rate capRedemption can return coins > 0 with a value that rounds to 0.00.
    ...(deferSettlement && coins ? { pendingCoinRedemption: { coins: coins.coinsSpent, amount: coins.currencyValue } } : {}),
  };

  // Stripe orders start only once Stripe confirms payment.
  const status = zoneRow ? (paymentMethodId === "stripe" ? "pending" : "active") : "waitlisted";
  const selectedStrategyIds = (selections.deliveryStrategyIds ?? []).flatMap((id) => snapshot.deliveryCharges?.deliveryStrategies.find((x) => x.publicId === id)?.publicId ?? []);
  // The place type: picked, else the strategies' own (buildPricingCatalog checked they agree).
  const tagId = selections.deliveryTagId ?? snapshot.deliveryCharges?.deliveryStrategies.find((x) => x.publicId === selections.deliveryStrategyIds?.[0])?.groupPublicId ?? null;
  const selectedTagId = tagId ? (await resolveDropOff(db, { tagId, strategyIds: [] })).tagId : null;
  const selectedAddressTag = selections.addressTagId ? snapshot.deliveryCharges?.addressTags.find((a) => a.publicId === selections.addressTagId) : null;

  const orderId = newOrderId();
  const paymentId = newPaymentId();
  const orderValues = {
      id: orderId,
      userId,
      planId: plan.publicId,
      mealSizeId: mealSize.publicId,
      frequencyId: frequency.publicId,
      persons: selections.persons,
      ordering: rules.ordering,
      unitsPerDelivery: quantity ? selections.unitsPerDelivery ?? null : null,
      draftDishPicks,
      mealSlots,
      // Add-on rows ride in every tiffin, so picks and kitchen counts include them.
      categoryCounts: countsWithAddons(categoryCounts, pricingCatalog.addons),
      eatingDays: quantity ? null : selections.eatingDays ?? null,
      // Legacy readers (meal grids, posters) still key off these flags, so mirror the eating days.
      includeSaturday: quantity ? false : selections.eatingDays ? selections.eatingDays.includes("sat") : selections.includeSaturday,
      includeSunday: quantity ? false : selections.eatingDays ? selections.eatingDays.includes("sun") : selections.includeSunday,
      durationWeeks: selections.durationWeeks,
      trialLength: trial?.length ?? null,
      trialWeekdays: trial?.weekdays ?? null,
      // Paused days go to the end of the plan unless the customer turns it off.
      autoMovePaused: true,
      startDate: selections.startDate,
      tiffinCount: pricing.tiffinCount,
      perTiffinPrice: pricing.perTiffinPrice.toFixed(2),
      pricingSnapshot,
      total: pricing.total.toFixed(2),
      deliveryCharge: (pricing.deliveryCharge?.totalDeliveryCharge ?? 0).toFixed(2),
      deliveryStrategyIds: selectedStrategyIds,
      deliveryTagId: selectedTagId,
      addressTagId: selectedAddressTag?.publicId ?? null,
      status,
      deploymentId,
      zoneId: zoneRow?.publicId ?? null,
      addressId: savedAddress.id,
      fullName: contact.fullName,
      addressLine: contact.addressLine,
      addressUnit: contact.addressUnit?.trim() || null,
      city: contact.city,
      postalCode: contact.postalCode,
      deliveryInstructions: contact.deliveryInstructions?.trim() || null,
      latitude: contact.lat ?? null,
      longitude: contact.lng ?? null,
      currentOwner: defaultOwnerId,
      createdBy: actorId,
      organizationId,
      metaAttribution: metaAttribution && Object.keys(metaAttribution).length ? metaAttribution : null,
      metaPurchaseEligible,
  };
  // A plan that cannot be laid out refuses the order here, before any write (Postgres did it inside the transaction).
  if (status === "active") {
    const freqRow = await deps.calendar.freq(orderValues as never);
    if (!freqRow) throw new ValidationError("Delivery frequency not found");
    plannedDeliveryRows(orderValues as never, freqRow);
  }

  const recorded = await withLease(`plan-start:${userId}:${plan.foodCategory}`, async (still, fence) => {
    // "active" and "paused" orders reserve real calendar days, so a second one starting inside that band would double-book delivery.
    // Waitlisted orders never get deliveries and do not count. The lease makes this check and the insert one step.
    await assertStartable(db, { userId, foodCategory: plan.foodCategory, organizationId, startDate: selections.startDate, durationWeeks: selections.durationWeeks });

    const stmts: Stmt[] = [
      fence,
      db.insert(s.orders).values(orderValues as never),
    ];
    // The structured counterpart to the add-on lines inside the snapshot; pricingCatalog.addons is already validated and clamped.
    for (const a of pricingCatalog.addons) {
      if (!a.planKey) throw new Error(`Add-on ${a.key} has no plan`);
      stmts.push(db.insert(s.orderAddons).values({
        orderId, addonKey: a.key, addonName: a.name, category: a.category,
        planId: drizzleSql`(select id from plans where key = ${a.planKey})`,
        fallbackPlanIds: drizzleSql`coalesce((select fallback_plan_ids from addons where key = ${a.key}), '[]')`,
        tuAmount: a.tuAmount.toFixed(2), pricePerTiffin: a.pricePerTiffin.toFixed(2), qty: a.qty,
        amount: round2(a.pricePerTiffin * a.qty * pricing.tiffinCount).toFixed(2), organizationId,
      } as never));
    }
    stmts.push(db.insert(s.payments).values({
      id: paymentId, orderId,
      status: deferSettlement ? "awaiting_payment" : "simulated_paid",
      method: paymentMethodId as PaymentMethodValue,
      amount: pricing.total.toFixed(2),
      createdBy: actorId,
      taxSource: pricingSnapshot.tax?.source ?? null,
      taxCalculationId: pricingSnapshot.tax?.calculationId ?? null,
      organizationId,
      ...(paymentMethodId === "stripe" ? { expiresAt: now + (staffCreated ? STRIPE_STAFF_ORDER_TTL_MS : STRIPE_ORDER_TTL_MS) } : {}),
    } as never));
    // Real-method checkouts credit the ledger when staff verify; the no-rail path is settled on the spot.
    if (!deferSettlement) {
      stmts.push(db.insert(s.ledgerEntries).values({ userId, orderId, paymentId, direction: "credit", type: "payment", amount: pricing.total.toFixed(2), organizationId } as never));
    }
    if (coins) {
      // A real method HOLDS the coins now, so the same coins cannot fund a second order while this one waits. verifyPayment settles the
      // hold; if payment never lands it lapses and the coins return on their own. The guard aborts the batch when the wallet cannot cover it.
      stmts.push(coinBalanceAtLeast(userId, quotedBalance, now), ...coinSpendSql({ userId, coins: coins.coinsSpent, currencyValue: coins.currencyValue, orderId, reservedUntil: deferSettlement ? now + COIN_HOLD_TTL_MS : null, now }), coinSpendAssert(orderId));
    }
    if (redemptions.some((r) => r.coupon.kind === "first_order")) stmts.push(firstOrderStillFree(userId, orderId));
    stmts.push(db.insert(s.orderActivities).values({ orderId, type: "created", toStatus: status, createdBy: actorId, organizationId } as never));

    // Cash is collected on delivery, so the customer gets a confirmation that says payment is still due.
    if (paymentMethodId === "cash") {
      stmts.push(...(await deps.notices({
        event: "order_created", recipientId: userId, title: "Order received",
        body: `We've got order ${deploymentId}. Payment of ${formatMoney(pricing.total)} is due in cash on delivery.`,
        href: "/me/deliveries",
        data: { ...orderBrand(plan.planType), order: orderTemplateVars(deploymentId, contact.fullName, { paymentNote: `Payment of ${formatMoney(pricing.total)} is due in cash on delivery.` }) },
        dedupeKey: `order_created:${orderId}`,
      })));
    }
    if (coins) {
      stmts.push(...(await deps.notices({
        event: "wallet_redeemed", recipientId: userId, title: "Coins applied to your order",
        body: `${coins.coinsSpent} coins (${formatMoney(coins.currencyValue)}) were applied to order ${deploymentId}.`,
        href: "/me/wallet",
        data: { ...orderBrand(plan.planType), wallet: { coins: String(coins.coinsSpent), value: formatMoney(coins.currencyValue), orderCode: deploymentId, customerName: contact.fullName || "there" } },
        dedupeKey: `wallet_redeemed:${orderId}`,
      })));
    }

    if (!(await still())) throw new ValidationError("Your order took too long to place. Please try again.");
    try {
      await commit(db, stmts);
    } catch (e) {
      if (isOverflow(e)) {
        throw new ValidationError(coins || redemptions.some((r) => r.coupon.kind === "first_order")
          ? "Your coins or first-order offer changed while the order was being placed. Check the price again."
          : "Your order took too long to place. Please try again.");
      }
      throw e;
    }
    // A paid-on-creation order (the no-rail path) redeems its coupons now. Real methods defer until payment is verified, so an
    // abandoned order burns no coupon budget. A refused redemption voids the order; the Postgres version rolled it back.
    if (!deferSettlement) {
      try {
        for (const r of redemptions) {
          await redeemCoupon(db, { coupon: r.coupon, userId, orderId, redeemedBy: r.redeemedBy, amountApplied: r.amount, context: { subtotal: basePricing.subtotal, foodCategory: plan.foodCategory, kind: r.coupon.kind } });
        }
      } catch (e) {
        await voidOrder(db, { orderId, userId, hadCoins: coins != null, fromStatus: status, actorId, organizationId, reason: e instanceof Error ? e.message : "coupon could not be redeemed" });
        throw e;
      }
    }
    // Still under the plan-start lease: the next checkout's overlap check must see this order's delivery rows, holiday extras included.
    // Never fatal. The plan was checked before the commit, so a failure here is a holiday with no free day or a lost connection: the order
    // stands and a sweep can lay it out; refusing now would leave a paid order the customer cannot retry (the overlap guard).
    const [created] = await db.select().from(s.orders).where(eq(s.orders.id, orderId));
    if (created?.status === "active") {
      try {
        await materializeDeliveries(db, orderId, deps.calendar, now);
        await applyHolidaysToOrder(db, orderId, deps.calendar, actorId, now);
      } catch (e) {
        deps.log.error({ err: e, orderId }, "delivery scheduling failed after the order was placed");
      }
      if (!deferSettlement) await deps.awards(db, created).catch((e) => deps.log.error({ err: e, orderId }, "order awards failed"));
    }
    // Drop-off belongs to the address: the one picked under it at checkout is saved back to it, new or already in the book. After the
    // commit, so a refused checkout leaves the saved address untouched.
    if (input.addressPublicId || selections.deliveryTagId || selections.deliveryStrategyIds?.length) {
      await setAddressDropOff(db, userId, savedAddress.id, { tagId: selections.deliveryTagId ?? null, strategyIds: selections.deliveryStrategyIds ?? [] })
        .catch((e) => deps.log.error({ err: e, orderId }, "saving the drop-off to the address failed"));
    }
    return { orderId, paymentId };
  });

  // A new card checkout replaces the customer's older unpaid one, only once this order is safely committed (staff-made orders are left alone).
  if (paymentMethodId === "stripe" && !staffCreated) {
    try { await deps.replaceOlderUnpaid(userId, orderId); } catch (e) { deps.log.error({ err: e }, "replacing older unpaid stripe order failed"); }
  }
  if (!deferSettlement) deps.metaPurchase(recorded.paymentId);
  try {
    await deps.recordPurchase({ orderId, userId, inquiryId: opts.inquiryId, contact: { fullName: contact.fullName, email, phone }, kind: trial ? "trial" : "plan", source: staffCreated ? "manual" : "website" });
  } catch (e) {
    deps.log.error({ err: e, orderId }, "inquiry link failed");
  }
  return { deploymentId, publicId: orderId, paymentPublicId: recorded.paymentId };
}

/**
 * Last word on "first order only": the check at pricing time reads before the lease, and the lease is per food category, so two
 * checkouts in different categories could both take the offer. Inside the batch the single writer settles it: abort when another
 * order of this customer was ever paid (or imported) or already holds a first-order coupon.
 */
function firstOrderStillFree(userId: string, orderId: string): Sql {
  const captured = CAPTURED.map(() => "?").join(", ");
  return {
    sql: `SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM orders o LEFT JOIN payments p ON p.order_id = o.id
      WHERE o.user_id = ? AND o.id <> ? AND (
        p.status IN (${captured}) OR o.deployment_id LIKE ?
        OR (o.status <> 'cancelled' AND EXISTS (SELECT 1 FROM json_each(coalesce(json_extract(o.pricing_snapshot, '$.pendingRedemptions'), '[]')) r
            JOIN coupons c ON c.id = json_extract(r.value, '$.couponPublicId') WHERE c.kind = 'first_order'))
      )) THEN 1 ELSE abs(-9223372036854775808) END`,
    params: [userId, orderId, ...CAPTURED, `${WP_PREFIX}%`],
  };
}

async function voidOrder(db: Db, a: { orderId: string; userId: string; hadCoins: boolean; fromStatus: string; actorId: string | null; organizationId: string | null; reason: string }): Promise<void> {
  if (a.hadCoins) await reverseCoinRedemption(db, { userId: a.userId, orderId: a.orderId });
  await commit(db, [
    db.update(s.orders).set({ status: "cancelled", updatedBy: a.actorId }).where(eq(s.orders.id, a.orderId)),
    db.insert(s.orderActivities).values({ orderId: a.orderId, type: "note", note: `Order voided: ${a.reason}`, fromStatus: a.fromStatus, toStatus: "cancelled", createdBy: a.actorId, organizationId: a.organizationId } as never),
  ]);
}

export interface CreateOrderInput {
  /** A saved address to use as the plan's main address (must belong to the customer). Omitted = save the typed contact address. */
  addressPublicId?: string | null;
  /** `dishPicks` is untrusted checkout input of a meal plan; it is parsed where it is stored. */
  selections: PricingSelections & { dishPicks?: unknown };
  planKey: string;
  contact: {
    fullName: string;
    phone: string;
    email: string;
    addressLine: string;
    // Always a distinct, customer-typed field — Google's formatted address has
    // no reliable subpremise/unit field, so this is never parsed out of
    // addressLine. deliveryInstructions is one free-text note (gate code,
    // leave at door, etc.), same pattern as Amazon.
    addressUnit?: string | null;
    city: string;
    postalCode: string;
    deliveryInstructions?: string | null;
    // Resolved via @foundry/places' resolveAndPersist() at the action layer, not here —
    // this service only stores whatever it's given, null when omitted.
    lat?: number | null;
    lng?: number | null;
  };
  // Internal users.id of the lead owner to carry onto the order (set by the
  // convert flow so the order inherits the inquiry's currentOwner). Null/omitted
  // for ordinary checkout.
  currentOwner?: bigint | null;
  // Customer-entered public coupon code. Re-resolved server-side here — never
  // trust a client-sent discount amount.
  couponCode?: string | null;
  // Several typed codes; couponCode is merged in.
  couponCodes?: string[] | null;
  // Staff-applied rep daily coupon: the code the actor owns plus the amount they
  // requested (clamped to the dual ceiling on the server). A requestedAmount that
  // arrives without a backing valid rep coupon owned by the actor is rejected.
  repCoupon?: { code: string; requestedAmount: number } | null;
  // Wallet coins the customer wants to spend — a COUNT, never an amount. The
  // server resolves the currency value against the active coin_rate.
  coins?: number;
  // Chosen payment method id (maps to payment_method enum / PaymentMethodConfig.id).
  // Omitted or "simulated" → today's simulated_paid path (also the fallback when no
  // methods are enabled). A real method requires it to be enabled in payment_config.
  paymentMethodId?: string | null;
}

export interface CreateOrderOptions {
  // Who performed the action — stamped as createdBy (the acting user's public_id).
  // For an agent order this is the staff member, NOT the order owner.
  actorId?: string | null;
  // The account the order belongs to (the owner's public_id). Set for a
  // logged-in customer's own checkout so the order attaches to their real
  // account regardless of the phone typed. Omitted for anonymous checkout and
  // agent orders, which resolve/provision the customer by phone.
  ownerUserId?: string | null;
  // Client the checkout resolved to (resolveRequestOrg), so the priced
  // catalog snapshot matches the one the customer's wizard/checkout priced
  // against. NOT the org the order is stamped to — see getDefaultOrgId.
  orgId?: string | null;
  // Staff-only (set by dashboard server actions, never from client input): may
  // order a hidden custom meal size for any customer.
  allowCustomMeal?: boolean;
  /** Staff-created order: a Stripe payment link stays payable for 7 days instead of 48 hours. */
  staffCreated?: boolean;
  /** The inquiry this order comes from (staff convert); otherwise recordPurchase finds or creates one. */
  inquiryId?: string;
  // Staff-only: replaces a custom meal's computed per-tiffin base price before
  // the pricing engine runs (discounts still apply).
  basePriceOverride?: number;
  /** Meta CAPI browser context from the customer's checkout request. */
  metaAttribution?: {
    clientIpAddress?: string;
    clientUserAgent?: string;
    fbp?: string;
    fbc?: string;
    eventSourceUrl?: string;
    externalId?: string;
    utm?: Utm;
  } | null;
  /** False for renewals — Purchase CAPI is first-plan only. Default true. */
  metaPurchaseEligible?: boolean;
}
