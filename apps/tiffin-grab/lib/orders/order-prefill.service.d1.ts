import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

/** The customer's most recent plan (cancelled ones skipped) inside the visible organizations. */
export async function findRenewableOrder(db: Db, customerPublicId: string, visible: Visible) {
  if (noVisibleOrgs(visible)) return null;
  const [last] = await db
    .select({ publicId: s.orders.publicId, deploymentId: s.orders.deploymentId })
    .from(s.orders)
    .innerJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(and(
      eq(s.users.publicId, customerPublicId),
      ne(s.orders.status, "cancelled"),
      orgScope(s.orders.organizationId, visible),
    ))
    .orderBy(desc(s.orders.startDate), desc(s.orders.createdAt))
    .limit(1);
  return last ?? null;
}

/** An order's plan, size, frequency, address and add-ons as the inputs an estimate or renewal starts from. */
export async function readOrderPrefill(db: Db, orderPublicId: string, visible: Visible = "all") {
  if (noVisibleOrgs(visible)) return null;
  const [o] = await db
    .select({
      userPublicId: s.users.publicId,
      fullName: s.users.name,
      phone: s.users.phone,
      email: s.users.email,
      planKey: s.plans.key,
      mealSizeId: s.mealSizes.publicId,
      frequencyKey: s.deliveryFrequencies.key,
      eatingDays: s.orders.eatingDays,
      persons: s.orders.persons,
      mealSlots: s.orders.mealSlots,
      includeSaturday: s.orders.includeSaturday,
      includeSunday: s.orders.includeSunday,
      durationWeeks: s.orders.durationWeeks,
      trialLength: s.orders.trialLength,
      ordering: s.orders.ordering,
      unitsPerDelivery: s.orders.unitsPerDelivery,
      addressLine: s.orders.addressLine,
      city: s.orders.city,
      postalCode: s.orders.postalCode,
      orderId: s.orders.id,
      // Only a still-saved address can be re-picked; an archived one falls back to the typed fields.
      addressPublicId: s.customerAddresses.publicId,
    })
    .from(s.orders)
    .leftJoin(s.customerAddresses, and(eq(s.orders.addressId, s.customerAddresses.id), isNull(s.customerAddresses.archivedAt)))
    .innerJoin(s.users, eq(s.orders.userId, s.users.id))
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .where(and(eq(s.orders.publicId, orderPublicId), orgScope(s.orders.organizationId, visible)))
    .limit(1);
  if (!o) return null;
  // A trial has no add-ons and leaves the size empty, so nothing to carry.
  const addons = o.trialLength != null ? [] : await db
    .select({ key: s.orderAddons.addonKey, qty: s.orderAddons.qty })
    .from(s.orderAddons)
    .where(eq(s.orderAddons.orderId, o.orderId))
    .orderBy(asc(s.orderAddons.addonKey));
  return { ...o, addons };
}
