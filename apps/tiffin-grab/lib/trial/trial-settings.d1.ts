import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { templateOf, weeklyLimits } from "@/lib/catalog/templates";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { assertTrialMax, type TrialSettings } from "./schedule";

const OFF: TrialSettings = { frequencyKey: null, weekdays: [], maxDays: null, minUnits: null };

/** A client's own row wins; otherwise the app-wide row. Trials are off when neither names an active frequency and a max. */
export async function getTrialSettingsD1(db: Db, orgId: string | null, foodCategory = "tiffin"): Promise<TrialSettings> {
  const [row] = await db
    .select({ maxDays: s.trialSettings.maxDays, minUnits: s.trialSettings.minUnits, key: s.deliveryFrequencies.key, weekdays: s.deliveryFrequencies.weekdays, active: s.deliveryFrequencies.active })
    .from(s.trialSettings)
    .leftJoin(s.deliveryFrequencies, eq(s.deliveryFrequencies.id, s.trialSettings.deliveryFrequencyId))
    .where(and(eq(s.trialSettings.foodCategory, foodCategory), orgId ? or(eq(s.trialSettings.organizationId, orgId), isNull(s.trialSettings.organizationId)) : isNull(s.trialSettings.organizationId)))
    .orderBy(asc(sql`${s.trialSettings.organizationId} is null`))
    .limit(1);
  if (!row?.key || !row.active || row.maxDays == null) return OFF;
  const weekdays = orderDeliveryDays({ frequencyKey: row.key, weekdays: row.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });
  return { frequencyKey: row.key, weekdays, maxDays: row.maxDays, minUnits: row.minUnits };
}

const newTrialId = makePublicId("trs");
const frequencyDaysOf = (f: { key: string; weekdays: string[] | null }) =>
  orderDeliveryDays({ frequencyKey: f.key, weekdays: f.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });

/** Both null turns trials off, and clears the minimum with it. The row is the client's own (null client = app-wide). */
export async function setTrialSettingsD1(
  db: Db,
  input: { frequencyKey: string | null; maxDays: number | null; minUnits?: number | null },
  orgId: string | null,
  foodCategory = "tiffin",
  actorId: string | null = null,
): Promise<void> {
  let values: { deliveryFrequencyId: string | null; maxDays: number | null; minUnits: number | null } = { deliveryFrequencyId: null, maxDays: null, minUnits: null };
  if (input.frequencyKey != null && input.maxDays != null) {
    const [f] = await db.select({ id: s.deliveryFrequencies.id, key: s.deliveryFrequencies.key, weekdays: s.deliveryFrequencies.weekdays })
      .from(s.deliveryFrequencies)
      .where(and(eq(s.deliveryFrequencies.key, input.frequencyKey), eq(s.deliveryFrequencies.foodCategory, foodCategory), eq(s.deliveryFrequencies.active, true)))
      .limit(1);
    if (!f) throw new ValidationError("Pick an active delivery frequency");
    const category = (await foodCategoryRef(db)).find((c) => c.key === foodCategory);
    const template = templateOf(category ?? { template: "tiffin" });
    if (template.ordering === "quantity") {
      const { max } = weeklyLimits(category ?? { minUnitsPerWeek: null, maxUnitsPerWeek: null }, template, await getAppSettingsD1(db));
      if (!Number.isInteger(input.maxDays) || input.maxDays < 1 || input.maxDays > max) throw new ValidationError(`Max meals must be 1 to ${max} for this food category`);
    } else assertTrialMax(input.maxDays, frequencyDaysOf(f));
    const minUnits = input.minUnits ?? null;
    if (minUnits != null && (!Number.isInteger(minUnits) || minUnits < 1 || minUnits > input.maxDays)) throw new ValidationError("The trial minimum can't be above the maximum");
    // The day pickers floor at 1 and cannot carry a minimum, so a days trial would fail at checkout.
    if (minUnits != null && template.ordering === "days") throw new ValidationError("Trial minimums are for meal categories");
    values = { deliveryFrequencyId: f.id, maxDays: input.maxDays, minUnits };
  }
  const mine = and(orgId ? eq(s.trialSettings.organizationId, orgId) : isNull(s.trialSettings.organizationId), eq(s.trialSettings.foodCategory, foodCategory));
  const [row] = await db.select({ id: s.trialSettings.id }).from(s.trialSettings).where(mine).limit(1);
  const now = Date.now();
  if (row) await db.update(s.trialSettings).set({ ...values, updatedAt: now, updatedBy: actorId } as never).where(eq(s.trialSettings.id, row.id));
  else await db.insert(s.trialSettings).values({ id: newTrialId(), ...values, foodCategory, organizationId: orgId, createdAt: now, updatedAt: now, createdBy: actorId, updatedBy: actorId } as never);
}
