import { enabledMethods } from "@foundry/payments";
import { and, desc, eq, gt, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { earliestPlanStart, frequencyStartDays, planStartDays } from "@/lib/dates/start-date";
import { todayFor } from "@/lib/dates/order-today";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service.d1";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { earliestNewPlanStart, lastRunningTiffinDate } from "@/lib/orders/order-window.d1";
import { lastTiffinSql } from "@/lib/orders/queries.d1";
import { UNSTARTED } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { getPaymentConfig } from "@/lib/payments/payment-config.d1";
import type { QuickRenewData } from "@/lib/renewals/quick-renew-types";
import { mealPrefill, renewSelections } from "@/lib/renewals/renew-selections";
import { createAddressServiceD1, type AddressDeps } from "@/lib/services/addresses.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import { pickRenewSource } from "./quick-renew.service.pure";

export { pickRenewSource, type QuickRenewData };

export type QuickRenewDeps = {
  loadBuilderInputs?: (orgId: string | null) => Promise<{ client: ClientCatalogSnapshot; today: Date; holidayDates: string[] }>;
  stripeMethodAvailable?: () => Promise<boolean>;
  addresses?: AddressDeps;
};

export const sourceColumns = {
  publicId: s.orders.id,
  status: s.orders.status,
  trialLength: s.orders.trialLength,
  endDate: lastTiffinSql,
  organizationId: s.orders.organizationId,
  planKey: s.plans.key,
  foodCategory: s.plans.foodCategory,
  planType: s.plans.planType,
  tagColor: s.plans.tagColor,
  tagLabel: s.plans.tagLabel,
  mealSizePublicId: s.mealSizes.id,
  frequencyKey: s.deliveryFrequencies.key,
  eatingDays: s.orders.eatingDays,
  durationWeeks: s.orders.durationWeeks,
  ordering: s.orders.ordering,
  unitsPerDelivery: s.orders.unitsPerDelivery,
};

function sourceQuery(db: Db) {
  return db
    .select(sourceColumns)
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id));
}

type Source = Awaited<ReturnType<typeof sourceQuery>>[number];

/**
 * The rail a renewal is quoted and charged on: card when Stripe is live (the pay link needs it), else the source
 * order's own method if still enabled, else the first enabled. One rule for every renewal preview.
 */
export async function defaultPaymentMethodId(
  db: Db,
  sourceMethodId: string | null,
  deps?: Pick<QuickRenewDeps, "stripeMethodAvailable">,
): Promise<string | null> {
  if (!deps?.stripeMethodAvailable) throw new Error("not ported: stripeMethodAvailable (lib/payments/stripe)");
  const enabled = enabledMethods(await getPaymentConfig(db)).map((m) => m.id);
  return (await deps.stripeMethodAvailable())
    ? "stripe"
    : sourceMethodId && enabled.includes(sourceMethodId)
      ? sourceMethodId
      : (enabled[0] ?? null);
}

async function build(
  db: Db,
  userId: string,
  orgId: string | null,
  src: Source | null,
  deps?: QuickRenewDeps,
): Promise<QuickRenewData | null> {
  if (!src) return null;
  if (!deps?.loadBuilderInputs) throw new Error("not ported: loadBuilderInputs (lib/wizard/builder-inputs)");
  const addressBook = createAddressServiceD1(db, deps.addresses ?? { zoneFor: async () => null });
  const [{ client, today, holidayDates }, minStartDate, lastTiffin, savedAddresses] = await Promise.all([
    deps.loadBuilderInputs(orgId),
    earliestNewPlanStart(db, userId, src.foodCategory),
    lastRunningTiffinDate(db, userId, src.foodCategory),
    addressBook.list({ userId, orgId }),
  ]);
  const addressDropOffs = await dropOffsFor(db, savedAddresses.map((a) => a.publicId));
  const plan = client.plans.find((p) => p.key === src.planKey);
  if (!plan) return null;
  const freq = client.frequencies.find((f) => f.key === src.frequencyKey);
  const startDate = earliestPlanStart(
    todayFor(today, client, plan.foodCategory),
    freq ? frequencyStartDays(freq) : planStartDays(plan.allowedStartDays),
    minStartDate,
    new Set(holidayDates),
  );
  const initial = renewSelections(
    client,
    {
      planKey: src.planKey,
      mealSizePublicId: src.mealSizePublicId,
      frequencyKey: src.frequencyKey,
      eatingDays: src.eatingDays as DayOfWeek[] | null,
      durationWeeks: src.durationWeeks,
      trialLength: src.trialLength,
      ordering: src.ordering,
      unitsPerDelivery: src.unitsPerDelivery,
    },
    startDate,
  );
  if (!initial) return null;
  const defaultAddressPublicId = (savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0])?.publicId ?? null;
  return {
    organizationId: orgId,
    defaultPaymentMethodId: await defaultPaymentMethodId(db, null, deps),
    catalog: client,
    initial,
    sourceOrderPublicId: src.publicId,
    minStartDate,
    lastTiffin,
    holidayDates,
    savedAddresses,
    addressDropOffs,
    defaultAddressPublicId,
    tagColor: src.tagColor,
    tagLabel: src.tagLabel,
  };
}

/**
 * The customer's most recent order as wizard picks for "order again": the same rule as quick renew
 * (frequency, days and weekends kept; a trial or a plan the catalog no longer sells gives an empty wizard).
 * Start date stays empty.
 */
export async function loadPriorSelections(
  db: Db,
  userId: string,
  client: ClientCatalogSnapshot,
  template: PlanType,
): Promise<WizardSelections> {
  const [last] = await db
    .select({
      planKey: s.plans.key,
      mealSizePublicId: s.mealSizes.id,
      frequencyKey: s.deliveryFrequencies.key,
      eatingDays: s.orders.eatingDays,
      durationWeeks: s.orders.durationWeeks,
      trialLength: s.orders.trialLength,
      ordering: s.orders.ordering,
      unitsPerDelivery: s.orders.unitsPerDelivery,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .where(and(eq(s.orders.userId, userId), eq(s.plans.planType, template)))
    .orderBy(desc(s.orders.createdAt), desc(sql`${s.orders}.rowid`))
    .limit(1);
  if (!last) return initialSelections;
  const src = { ...last, eatingDays: last.eatingDays as DayOfWeek[] | null };
  return renewSelections(client, src, "") || mealPrefill(client, src) || initialSelections;
}

/** Customer path: source = latest-ending renewable, non-trial order of the page's template. Never a weekly section's (bowls): its count is picked again in the builder. */
export async function loadQuickRenewForCustomer(
  db: Db,
  userId: string,
  orgId: string | null,
  template: PlanType,
  deps?: QuickRenewDeps,
): Promise<QuickRenewData | null> {
  return build(db, userId, orgId, pickRenewSource(await sourceQuery(db).where(and(eq(s.orders.userId, userId), or(eq(s.orders.ordering, "days"), ne(s.plans.planType, "tiffin")))), template), deps);
}

export type UnpaidRenewal = { publicId: string; deploymentId: string; payPublicId: string | null };

/** The source plan's own food category: an unpaid plan of another category is not its renewal. */
const sameCategoryAs = (planId: SQL | string) =>
  sql`exists (select 1 from plans as np, plans as sp where np.id = orders.plan_id and sp.id = ${planId} and np.food_category = sp.food_category)`;

async function queryUnpaidRenewal(db: Db, userId: string, extra: (SQL | undefined)[]): Promise<UnpaidRenewal | null> {
  const [row] = await db
    .select({
      publicId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      payPublicId: sql<string | null>`(select p.id from payments p where p.order_id = orders.id and p.method = 'stripe' and p.status = 'awaiting_payment' and p.addon_request is null order by p.created_at desc, p.rowid desc limit 1)`,
    })
    .from(s.orders)
    .where(and(eq(s.orders.userId, userId), orderStatusIn(UNSTARTED), ...extra))
    .limit(1);
  return row ?? null;
}

/**
 * Staff: a later order of the source order's customer, in the source order's own organization, that is not a running
 * plan yet (unpaid or waitlisted). The order page links to it so staff do not stack a duplicate.
 */
export async function findUnpaidRenewal(
  db: Db,
  order: { userId: string | null; organizationId: string | null; planId?: string; id?: string; publicId?: string; startDate?: string },
  visible?: Visible,
): Promise<UnpaidRenewal | null> {
  if (order.userId == null) return null;
  if (visible !== undefined && noVisibleOrgs(visible)) return null;
  const excludeId = order.publicId ?? order.id;
  return queryUnpaidRenewal(db, order.userId, [
    order.organizationId == null ? isNull(s.orders.organizationId) : eq(s.orders.organizationId, order.organizationId),
    visible !== undefined ? orgScope(s.orders.organizationId, visible) : undefined,
    excludeId ? ne(s.orders.id, excludeId) : undefined,
    order.startDate ? gt(s.orders.startDate, order.startDate) : undefined,
    order.planId != null ? sameCategoryAs(order.planId) : undefined,
  ]);
}

/** Customer /me/renew: /me skips org resolution, and the owner's userId already scopes the query, so no org filter. */
export function findUnpaidRenewalForOwner(db: Db, userId: string): Promise<UnpaidRenewal | null> {
  return queryUnpaidRenewal(db, userId, []);
}
