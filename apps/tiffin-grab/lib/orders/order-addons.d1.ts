import { eq } from "drizzle-orm";
import { ValidationError, formatMoney } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { openTiffinCount } from "@/lib/deliveries/tiffin-counts";
import { countsWithAddons } from "@/lib/menu/composition-counts";
import { fromCents, toCents } from "@/lib/money";
import { resolveAddonSelections, type ResolvedAddon } from "@/lib/pricing/build-catalog";
import { addAddonsToSnapshot } from "@/lib/pricing/mid-plan-addons";
import type { OrderPricingSnapshot } from "@/lib/pricing/types";
import { RUNNING, inOrderStatuses } from "./status";
import type { AddonDecision } from "./addon-settle.d1";

// stripe-charge.d1 pulls in the Stripe runtime, so the card total is worked out here from the same two columns.
const chargedCents = (p: { amount: string; surchargeAmount: string | null }) => toCents(p.amount) + toCents(p.surchargeAmount ?? 0);
const newAddonId = makePublicId("oad");
const newActivityId = makePublicId("oac");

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
