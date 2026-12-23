import { and, eq, gt, isNotNull, lte, sql as drizzleSql } from "drizzle-orm";
import { NotFoundError, ValidationError, formatMoney } from "@foundry/commons";
import { round2 } from "@foundry/commons/util/money";
import { findMethod } from "@foundry/payments";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { openTiffinCount } from "@/lib/deliveries/tiffin-counts";
import { countsWithAddons } from "@/lib/menu/composition-counts";
import { fromCents, toCents } from "@/lib/money";
import { canTakeAddonPayment } from "@/lib/orders/addon-eligibility";
import { cutoffSettingsFor } from "@/lib/settings/cutoff-hour";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";
import { resolveCheckoutTaxesWith, taxLinesFromQuote, type TaxDeps } from "@/lib/tax/checkout-taxes-core";
import { nextCutoffMs } from "./paid-start";
import { isQuantityOrder } from "./ordering";
import { withLease } from "./order-lock.d1";
import { resolveAddonSelections, type ResolvedAddon } from "@/lib/pricing/build-catalog";
import { addAddonsToSnapshot, type MidPlanAddonPricing } from "@/lib/pricing/mid-plan-addons";
import type { OrderPricingSnapshot } from "@/lib/pricing/types";
import { RUNNING, inOrderStatuses } from "./status";
import type { AddonDecision } from "./addon-settle.d1";
import { paymentMethod, type PaymentProof } from "@/db/d1/schema/orders";

// stripe-charge.d1 pulls in the Stripe runtime, so the card total is worked out here from the same two columns.
const chargedCents = (p: { amount: string; surchargeAmount: string | null }) => toCents(p.amount) + toCents(p.surchargeAmount ?? 0);
const newAddonId = makePublicId("oad");
const newActivityId = makePublicId("oac");
const newPaymentId = makePublicId("pay");

export const addonSummary = (addons: Pick<ResolvedAddon, "name" | "qty">[]) => addons.map((a) => (a.qty > 1 ? `${a.name} ×${a.qty}` : a.name)).join(", ");

type AddonRequest = { selections: { key: string; qty: number; pricePerTiffin: number }[]; taxes: { name: string; ratePct: number; amount?: number }[]; openTiffins: number; amountDue: number };

/**
 * What a paid add-on link does now: the one decision the settle shell records. Reads only. Applies to the tiffins open now (fewer than quoted
 * apply to those and refund the difference plus its share of the card surcharge); none open or a quantity the plan can no longer take refunds
 * it all; a plan that is no longer running, or a bad selection, keeps the money and flags a staff refund. The customer paid the quoted price,
 * not the catalog's current one. The writes are gated on the settle marker, so they land once, with the decision, or not at all.
 */
export async function decideAddonD1(
  db: Db,
  payment: { id: string; orderId: string; expiresAt: number | null; addonRequest: unknown },
  env: { loadSnapshot: (organizationId: string | null) => Promise<CatalogSnapshot>; now?: number },
): Promise<AddonDecision> {
  const now = env.now ?? Date.now();
  const req = payment.addonRequest as AddonRequest;
  const [pay] = await db.select({ amount: s.payments.amount, surchargeAmount: s.payments.surchargeAmount }).from(s.payments).where(eq(s.payments.id, payment.id)).limit(1);
  const [order] = await db.select().from(s.orders).where(eq(s.orders.id, payment.orderId)).limit(1);
  if (!pay || !order?.userId) throw new ValidationError("Order not found");
  const charged = chargedCents(pay);
  const notApplied = (why: string): AddonDecision => ({ kind: "not_applied", why });
  const refundAll = (why: string): AddonDecision => ({ kind: "refund_all", why, cents: charged });

  if (!inOrderStatuses(RUNNING, order.status)) return notApplied(`order ${order.status}`);
  const snapshot = order.pricingSnapshot as OrderPricingSnapshot | null;
  if (!snapshot) return notApplied("no pricing receipt");

  let addons: ResolvedAddon[];
  try {
    const resolved = resolveAddonSelections(await env.loadSnapshot(order.organizationId), req.selections.map(({ key, qty }) => ({ key, qty })));
    addons = resolved.map((a) => ({ ...a, pricePerTiffin: req.selections.find((x) => x.key === a.key)!.pricePerTiffin }));
  } catch (e) {
    if (e instanceof ValidationError) return notApplied(e.message);
    throw e;
  }

  // The same add-on may have been added another way since the link was made (it can still be paid after expiry).
  const existing = await db.select({ key: s.orderAddons.addonKey, qty: s.orderAddons.qty }).from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id));
  const over = addons.find((a) => existing.filter((e) => e.key === a.key).reduce((n, e) => n + e.qty, 0) + a.qty > a.maxQty);
  if (over) return refundAll(`${over.name} would exceed ${over.maxQty} per tiffin`);

  const rows = await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt, tiffinUnits: s.deliveries.tiffinUnits, complimentaryNote: s.deliveries.complimentaryNote, mergedIntoDeliveryId: s.deliveries.mergedIntoDeliveryId })
    .from(s.deliveries).where(eq(s.deliveries.orderId, order.id));
  const open = Math.min(openTiffinCount(order.tiffinCount, rows as never, now), req.openTiffins);
  if (open < 1) return refundAll("no tiffins left");

  // Stripe's tax amounts hold only for the quoted count; a smaller count is re-taxed from the rates.
  const taxes = open === req.openTiffins ? req.taxes : req.taxes.map(({ name, ratePct }) => ({ name, ratePct }));
  const pricing = addAddonsToSnapshot(snapshot, addons, open, taxes);
  const amountCents = toCents(pay.amount);
  // Exactly what was charged minus what was applied, so the two always add up, plus the same share of the card surcharge.
  const diffCents = Math.max(toCents(req.amountDue) - toCents(pricing.amountDue), 0);
  const surchargeShare = amountCents > 0 ? Math.round(((charged - amountCents) * diffCents) / amountCents) : 0;
  const refundCents = Math.min(diffCents + surchargeShare, charged);

  const counts = countsWithAddons((order.categoryCounts ?? {}) as Record<string, number>, addons);
  const text = `Add-ons added for the remaining ${open} tiffins: ${addonSummary(addons)} (${formatMoney(pricing.amountDue)})`;
  return {
    kind: "apply",
    refundCents,
    note: refundCents > 0 ? `Add-ons applied to ${open} of the ${req.openTiffins} tiffins quoted; refunding ${fromCents(refundCents)} to the card` : null,
    writes: (gate) => {
      const ok = `EXISTS (SELECT 1 FROM payment_effects WHERE id = ?)`;
      return [
        // The decision was made from this exact order. If anything moved it since, abort the whole batch (the marker claim with it) so the
        // step is retried and decides again from the new state, rather than writing a stale snapshot over it.
        { sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM orders WHERE id = ? AND status IN ('active', 'paused') AND total = ? AND updated_at IS ?) THEN 1 ELSE abs(-9223372036854775808) END`, params: [order.id, toCents(order.total), order.updatedAt ?? null] },
        { sql: `UPDATE orders SET total = total + ?, pricing_snapshot = ?, category_counts = ?, updated_at = ? WHERE id = ? AND ${ok}`, params: [toCents(pricing.amountDue), JSON.stringify(pricing.snapshot), JSON.stringify(counts), now, order.id, gate] },
        ...addons.map((a) => ({
          sql: `INSERT INTO order_addons (id, created_at, order_id, addon_key, addon_name, category, plan_id, fallback_plan_ids, tu_amount, price_per_tiffin, qty, amount, organization_id)
            SELECT ?, ?, ?, ?, ?, ?, p.id, coalesce((SELECT fallback_plan_ids FROM addons WHERE key = ?), '[]'), ?, ?, ?, ?, ? FROM plans p WHERE p.key = ? AND ${ok}`,
          params: [newAddonId(), now, order.id, a.key, a.name, a.category, a.key, toCents(a.tuAmount.toFixed(2)), toCents(a.pricePerTiffin.toFixed(2)), a.qty, toCents((a.pricePerTiffin * a.qty * open).toFixed(2)), order.organizationId, a.planKey, gate],
        })),
        { sql: `INSERT INTO order_activities (id, created_at, order_id, type, note, organization_id) SELECT ?, ?, ?, 'note', ?, ? WHERE ${ok}`, params: [newActivityId(), now, order.id, text, order.organizationId, gate] },
      ];
    },
  };
}

// ---- Staff paths: quote, record, and the Stripe link's lifecycle --------------------------------------------------------------------

type Order = typeof s.orders.$inferSelect;
type PaymentMethodValue = (typeof paymentMethod.enumValues)[number];
type TaxRate = { name: string; ratePct: number; amount?: number };
type AddonTax = { source: "stripe" | "fallback"; calculationId: string | null; taxableCents: number; taxes: TaxRate[] };
type Stmt = { toSQL(): { sql: string; params: unknown[] } } | { sql: string; params: unknown[] };
export type AddonSelection = { key: string; qty: number };
export type AddonQuote = { openTiffins: number; lines: { label: string; amount: number }[]; addonSubtotal: number; taxTotal: number; amountDue: number; newTotal: number };

/** What stays outside the database: the catalog and settings reads, the tax rule, and the one Stripe call a link needs. */
export type AddonAdminEnv = {
  loadSnapshot: (organizationId: string | null) => Promise<CatalogSnapshot>;
  paymentConfig: () => Promise<Parameters<typeof findMethod>[0]>;
  tax: TaxDeps;
  /** Cancels a link's open PaymentIntent; "in_flight" means it may be moving money. */
  cancelOpenIntent: (providerRef: string) => Promise<"cancelled" | "in_flight" | "none">;
  now?: () => number;
};

type Priced = { order: Order; addons: ResolvedAddon[]; openTiffins: number; method: { id: PaymentMethodValue; requireProof: boolean }; pricing: MidPlanAddonPricing; tax: AddonTax };

const newOrderTotal = (p: Pick<Priced, "order" | "pricing">): number => round2(Number(p.order.total) + p.pricing.amountDue);
const toQuote = (p: Priced): AddonQuote => ({ openTiffins: p.openTiffins, lines: p.pricing.lines, addonSubtotal: p.pricing.addonSubtotal, taxTotal: p.pricing.taxTotal, amountDue: p.pricing.amountDue, newTotal: newOrderTotal(p) });

const sqlOf = (q: Stmt) => ("toSQL" in q ? q.toSQL() : q);
async function commit(db: Db, stmts: Stmt[]): Promise<void> {
  const d1 = (db as unknown as { $client: { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<unknown> } }).$client;
  try {
    await d1.batch(stmts.map(sqlOf).map((q) => d1.prepare(q.sql).bind(...q.params)));
  } catch (e) {
    // The fence is `abs(min int)`: SQLite raises "integer overflow" when the order lease was lost mid-way.
    if (/overflow/i.test(String((e as Error)?.message ?? e)) || /overflow/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ""))) throw new ValidationError("This order was changed while saving. Try again.");
    throw e;
  }
}

/**
 * Every rule and number for a mid-plan add-on, shared by the quote and the save so the amount staff are shown is the amount written.
 * `presetTax` is the tax quoted just before the order lease was taken: under the lease Stripe is never called, and a different taxable
 * base means the price moved, so the amount check refuses the save. Nothing here writes.
 */
export async function priceAddonsD1(db: Db, env: AddonAdminEnv, orderId: string, selections: AddonSelection[], methodId: string, opts: { freshTax?: boolean; presetTax?: AddonTax } = {}): Promise<Priced> {
  const now = env.now?.() ?? Date.now();
  const [order] = await db.select().from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  if (!order) throw new NotFoundError(`Order not found: ${orderId}`);
  if (!inOrderStatuses(RUNNING, order.status)) throw new ValidationError(`Add-ons can only be added to a running plan (this one is ${order.status})`);
  if (order.trialLength != null) throw new ValidationError("A trial can't take add-ons");
  if (isQuantityOrder(order as never)) throw new ValidationError("A meal plan can't take add-ons");
  const [mealSize] = await db.select({ custom: s.mealSizes.custom }).from(s.mealSizes).where(eq(s.mealSizes.id, order.mealSizeId)).limit(1);
  if (mealSize?.custom) throw new ValidationError("A custom meal can't take add-ons; edit the custom meal instead");
  const snapshot = order.pricingSnapshot as OrderPricingSnapshot | null;
  if (!snapshot) throw new ValidationError("This order has no pricing receipt to add to");
  if (selections.length === 0) throw new ValidationError("Pick at least one add-on");
  if (new Set(selections.map((x) => x.key)).size !== selections.length) throw new ValidationError("Each add-on can only be listed once");
  if (!order.userId) throw new ValidationError("This order has no customer to bill");

  const paymentRows = await db.select({ status: s.payments.status, addonRequest: s.payments.addonRequest, expiresAt: s.payments.expiresAt }).from(s.payments).where(eq(s.payments.orderId, order.id));
  const blocker = canTakeAddonPayment(order, paymentRows, now);
  if (blocker) throw new ValidationError(blocker);

  const method = findMethod(await env.paymentConfig(), methodId);
  if (!method?.enabled || method.id === "simulated" || !(paymentMethod.enumValues as readonly string[]).includes(method.id)) throw new ValidationError("Choose the payment method the customer used");

  const addons = resolveAddonSelections(await env.loadSnapshot(order.organizationId), selections);
  const existing = await db.select({ key: s.orderAddons.addonKey, qty: s.orderAddons.qty }).from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id));
  for (const a of addons) {
    const have = existing.filter((e) => e.key === a.key).reduce((n, e) => n + e.qty, 0);
    if (have + a.qty > a.maxQty) throw new ValidationError(`${a.name}: at most ${a.maxQty} per tiffin, this plan already has ${have}`);
  }

  const rows = await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt, tiffinUnits: s.deliveries.tiffinUnits, complimentaryNote: s.deliveries.complimentaryNote, mergedIntoDeliveryId: s.deliveries.mergedIntoDeliveryId })
    .from(s.deliveries).where(eq(s.deliveries.orderId, order.id));
  const openTiffins = openTiffinCount(order.tiffinCount, rows as never, now);
  if (openTiffins < 1) throw new ValidationError("This plan has no tiffins left to add add-ons to");

  // Same rule as checkout: Stripe Tax on the add-on amount when it is on, else destination rates plus the chosen method's own taxes.
  const fallback = await resolveCheckoutTaxesWith(env.tax, { postalCode: order.postalCode, methodTaxes: method.taxes });
  const taxableCents = toCents(addAddonsToSnapshot(snapshot, addons, openTiffins, []).addonSubtotal);
  let tax: AddonTax = { source: "fallback", calculationId: null, taxableCents, taxes: fallback.taxes };
  if (opts.presetTax) {
    if (opts.presetTax.taxableCents === taxableCents) tax = opts.presetTax;
  } else {
    const quote = await env.tax.stripeTax({ taxableCents, reference: `addons:${order.id}`, address: { line1: order.addressLine ?? "", city: order.city, postalCode: order.postalCode ?? "", province: fallback.province } }, { cache: !opts.freshTax });
    // Stripe's own line amounts, not rate × base: the charge is later checked against Stripe's taxCents exactly.
    if (quote) tax = { source: "stripe", calculationId: quote.calculationId, taxableCents, taxes: taxLinesFromQuote(quote) };
  }
  return { order, addons, openTiffins, method: { id: method.id as PaymentMethodValue, requireProof: method.requireProof === true }, pricing: addAddonsToSnapshot(snapshot, addons, openTiffins, tax.taxes), tax };
}

/** What adding these add-ons would cost right now. No writes. Callers MUST check the order permission first. */
export async function quoteOrderAddonsD1(db: Db, env: AddonAdminEnv, orderId: string, selections: AddonSelection[], methodId: string): Promise<AddonQuote> {
  return toQuote(await priceAddonsD1(db, env, orderId, selections, methodId));
}

const orderNote = (db: Db, order: { id: string; organizationId: string | null }, note: string, actorId: string | null, now: number) =>
  db.insert(s.orderActivities).values({ orderId: order.id, type: "note", note, createdBy: actorId, organizationId: order.organizationId, createdAt: now } as never);

// The awaiting payment that carries a priced request until the next cutoff (see addOrderAddonsD1): nothing is applied until Stripe charges it.
async function linkStatements(db: Db, env: AddonAdminEnv, p: Priced, actorId: string | null, now: number): Promise<{ paymentId: string; stmts: Stmt[] }> {
  const { order, pricing } = p;
  const [plan] = await db.select({ foodCategory: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, order.planId)).limit(1);
  const cutoff = cutoffSettingsFor(await getAppSettingsD1(db, now), plan?.foodCategory ?? null);
  const request = {
    selections: p.addons.map((a) => ({ key: a.key, qty: a.qty, pricePerTiffin: a.pricePerTiffin })),
    taxes: p.tax.taxes, openTiffins: p.openTiffins, lines: pricing.lines, addonSubtotal: pricing.addonSubtotal, taxTotal: pricing.taxTotal, amountDue: pricing.amountDue, quotedAt: now,
  };
  const paymentId = newPaymentId();
  return {
    paymentId,
    stmts: [
      db.insert(s.payments).values({
        id: paymentId, orderId: order.id, status: "awaiting_payment", method: "stripe", amount: pricing.amountDue.toFixed(2), addonRequest: request as never,
        expiresAt: nextCutoffMs(now, cutoff), note: `Add-ons: ${addonSummary(p.addons)}`, taxSource: p.tax.source, taxCalculationId: p.tax.calculationId, createdBy: actorId, organizationId: order.organizationId, createdAt: now,
      } as never),
      orderNote(db, order, "Add-on payment link created", actorId, now),
    ],
  };
}

const VOID = 0;

/** Locks the link against a charge in progress; refuses a card that may be mid-payment. Returns the lock to release. */
async function lockOpenLink(db: Db, env: AddonAdminEnv, paymentId: string) {
  const key = `stripe-charge:${paymentId}`;
  const holder = crypto.randomUUID();
  if (!(await acquireLease(key, holder, 180_000))) throw new ValidationError("This link is being paid right now. Try again in a moment.");
  try {
    const [pay] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
    if (!pay?.addonRequest) throw new NotFoundError(`Add-on payment not found: ${paymentId}`);
    if (pay.status !== "awaiting_payment" || pay.expiresAt === VOID) throw new ValidationError("This link is no longer open");
    if (pay.providerRef && (await env.cancelOpenIntent(pay.providerRef)) === "in_flight") {
      throw new ValidationError("A card payment on this link is in progress or already went through. Check Stripe before changing it.");
    }
    return { pay, release: () => releaseLease(key, holder).catch(() => {}) };
  } catch (e) {
    await releaseLease(key, holder).catch(() => {});
    throw e;
  }
}

const voidStatements = (db: Db, pay: { id: string; orderId: string; organizationId: string | null }, why: string, activity: string, actorId: string | null, now: number): Stmt[] => [
  db.update(s.payments).set({ status: "rejected", expiresAt: VOID, note: why }).where(and(eq(s.payments.id, pay.id), eq(s.payments.status, "awaiting_payment"))),
  orderNote(db, { id: pay.orderId, organizationId: pay.organizationId }, activity, actorId, now),
];

/**
 * An expired link stops blocking a new one, but its intent can still complete (3DS left open at the cutoff) and settle would apply both.
 * Void each one, cancelling its intent, before a new link exists.
 */
async function voidExpiredLinks(db: Db, env: AddonAdminEnv, orderId: string, actorId: string | null, now: number): Promise<void> {
  const stale = await db.select({ id: s.payments.id }).from(s.payments)
    .where(and(eq(s.payments.orderId, orderId), isNotNull(s.payments.addonRequest), eq(s.payments.status, "awaiting_payment"), gt(s.payments.expiresAt, VOID), lte(s.payments.expiresAt, now)));
  for (const { id } of stale) {
    let lock;
    try {
      lock = await lockOpenLink(db, env, id);
    } catch (e) {
      if (e instanceof ValidationError) throw new ValidationError("A card payment on the expired add-on link may still be going through. Check Stripe before making a new link.");
      throw e;
    }
    try {
      await commit(db, voidStatements(db, lock.pay, "Replaced", "Expired add-on payment link voided", actorId, now));
    } finally {
      await lock.release();
    }
  }
}

/**
 * Staff add add-ons to a running plan and record the money they already hold for them. The payment is written as paid, never awaiting: an
 * open payment on an order holds kitchen and dispatch and locks the customer's calendar. Stripe is the exception: nothing is applied yet, one
 * awaiting add-on payment carries the priced request until the next cutoff and settleAddonPayment applies it when the card is charged.
 * Priced and written under the order lease in ONE guarded batch. Callers MUST check the order permission first.
 */
export async function addOrderAddonsD1(
  db: Db,
  env: AddonAdminEnv,
  orderId: string,
  input: { selections: AddonSelection[]; methodId: string; expectedAmountDue: number; proof?: PaymentProof | null; reference?: string | null },
  actorId: string | null,
): Promise<AddonQuote & { paymentId?: string }> {
  const now = env.now?.() ?? Date.now();
  // Stripe Tax is asked before the order lease is taken, never while holding it.
  const { tax: presetTax } = await priceAddonsD1(db, env, orderId, input.selections, input.methodId, { freshTax: true });
  await voidExpiredLinks(db, env, orderId, actorId, now);
  return withLease(`order:${orderId}`, async (still, fence) => {
    const p = await priceAddonsD1(db, env, orderId, input.selections, input.methodId, { presetTax });
    const { order, pricing } = p;
    // A check only: the amount written below is always the server's. Prices and cutoffs move between the quote on screen and Save.
    if (pricing.amountDue.toFixed(2) !== input.expectedAmountDue.toFixed(2)) throw new ValidationError(`The amount changed to ${formatMoney(pricing.amountDue)}. Check with the customer and try again.`);

    if (p.method.id === "stripe" && pricing.amountDue > 0) {
      const link = await linkStatements(db, env, p, actorId, now);
      if (!(await still())) throw new ValidationError("This order was changed while saving. Try again.");
      await commit(db, [fence, ...link.stmts]);
      return { ...toQuote(p), paymentId: link.paymentId };
    }

    const proof = input.proof ?? null;
    const reference = input.reference?.trim() || null;
    if (pricing.amountDue > 0 && p.method.requireProof && !proof) throw new ValidationError("Attach the payment screenshot");

    const cents = toCents(pricing.amountDue);
    const stmts: Stmt[] = [
      fence,
      db.update(s.orders).set({
        total: drizzleSql`total + ${cents}` as never, pricingSnapshot: pricing.snapshot as never,
        categoryCounts: countsWithAddons((order.categoryCounts ?? {}) as Record<string, number>, p.addons), updatedBy: actorId, updatedAt: now,
      } as never).where(eq(s.orders.id, order.id)),
      ...p.addons.map((a) => db.insert(s.orderAddons).values({
        orderId: order.id, addonKey: a.key, addonName: a.name, category: a.category,
        planId: drizzleSql`(select id from plans where key = ${a.planKey})`,
        fallbackPlanIds: drizzleSql`coalesce((select fallback_plan_ids from addons where key = ${a.key}), '[]')`,
        tuAmount: a.tuAmount.toFixed(2), pricePerTiffin: a.pricePerTiffin.toFixed(2), qty: a.qty,
        amount: round2(a.pricePerTiffin * a.qty * p.openTiffins).toFixed(2), organizationId: order.organizationId, createdBy: actorId, createdAt: now,
      } as never)),
      orderNote(db, order, `Add-ons added for the remaining ${p.openTiffins} tiffins: ${addonSummary(p.addons)} (${formatMoney(pricing.amountDue)})`, actorId, now),
    ];
    let paymentId: string | undefined;
    if (pricing.amountDue > 0) {
      paymentId = newPaymentId();
      stmts.push(
        db.insert(s.payments).values({
          id: paymentId, orderId: order.id, status: "paid", method: p.method.id, amount: pricing.amountDue.toFixed(2), claimedAt: now, capturedAt: now, reference, proof: proof as never,
          note: `Add-ons: ${addonSummary(p.addons)}`, createdBy: actorId, organizationId: order.organizationId, createdAt: now,
        } as never),
        db.insert(s.ledgerEntries).values({ userId: order.userId!, orderId: order.id, paymentId, direction: "credit", type: "payment", amount: pricing.amountDue.toFixed(2), organizationId: order.organizationId, createdAt: now, createdBy: actorId } as never),
        db.insert(s.orderActivities).values({ orderId: order.id, type: "payment_verified", note: `${p.method.id} · ${pricing.amountDue.toFixed(2)}`, createdBy: actorId, organizationId: order.organizationId, createdAt: now } as never),
      );
    }
    if (!(await still())) throw new ValidationError("This order was changed while saving. Try again.");
    await commit(db, stmts);
    return { ...toQuote(p), ...(paymentId ? { paymentId } : {}) };
  });
}

/** Staff cancel an open add-on link. Callers MUST check the order permission first. */
export async function cancelAddonPaymentD1(db: Db, env: AddonAdminEnv, paymentId: string, actorId: string | null): Promise<void> {
  const lock = await lockOpenLink(db, env, paymentId);
  try {
    await commit(db, voidStatements(db, lock.pay, "Cancelled by staff", "Add-on payment link cancelled", actorId, env.now?.() ?? Date.now()));
  } finally {
    await lock.release();
  }
}

/**
 * Replaces an expired add-on link with a new one priced for the tiffins open today (same add-ons, current prices and tax). The old row is
 * void and the new one is written in the same guarded batch. Callers MUST check the order permission first.
 */
export async function regenerateAddonPaymentD1(db: Db, env: AddonAdminEnv, paymentId: string, actorId: string | null): Promise<{ paymentId: string; amountDue: number }> {
  const now = env.now?.() ?? Date.now();
  const [old] = await db.select({ addonRequest: s.payments.addonRequest, expiresAt: s.payments.expiresAt, orderId: s.payments.orderId }).from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
  if (!old?.addonRequest) throw new NotFoundError(`Add-on payment not found: ${paymentId}`);
  if (old.expiresAt == null || old.expiresAt > now) throw new ValidationError("This link has not expired. Cancel it to make a new one.");
  const selections = (old.addonRequest as AddonRequest).selections.map(({ key, qty }) => ({ key, qty }));
  const { tax: presetTax } = await priceAddonsD1(db, env, old.orderId, selections, "stripe", { freshTax: true });
  const lock = await lockOpenLink(db, env, paymentId);
  try {
    return await withLease(`order:${old.orderId}`, async (still, fence) => {
      // The old link no longer counts against the order once it is void, so the new quote is priced as if it were already gone.
      await commit(db, voidStatements(db, lock.pay, "Replaced", "Add-on payment link replaced", actorId, now));
      const p = await priceAddonsD1(db, env, old.orderId, selections, "stripe", { presetTax });
      if (p.pricing.amountDue <= 0) throw new ValidationError("These add-ons no longer cost anything");
      const link = await linkStatements(db, env, p, actorId, now);
      if (!(await still())) throw new ValidationError("This order was changed while saving. Try again.");
      await commit(db, [fence, ...link.stmts]);
      return { paymentId: link.paymentId, amountDue: p.pricing.amountDue };
    });
  } finally {
    await lock.release();
  }
}
