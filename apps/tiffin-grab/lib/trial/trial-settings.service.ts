import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { UpdatableRepository } from "@foundry/database";
import { ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { deliveryFrequencies, trialSettings } from "@/db/schema";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { TEMPLATES, weeklyLimits } from "@/lib/catalog/templates";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { assertTrialMax, type TrialSettings } from "@/lib/trial/schedule";
import { SessionUpdatableService } from "../services/session-service";

class TrialSettingsService extends SessionUpdatableService<typeof trialSettings> {}

const trialSettingsEntity = new TrialSettingsService(
  new UpdatableRepository(db, trialSettings, trialSettings.publicId, trialSettings.id),
);

// Exact match like @foundry/delivery's per-org config: null org is the app-wide row.
const forOrg = (orgId?: string | null) =>
  orgId ? eq(trialSettings.organizationId, orgId) : isNull(trialSettings.organizationId);

const OFF: TrialSettings = { frequencyKey: null, weekdays: [], maxDays: null, minUnits: null };

const frequencyDays = (f: { key: string; weekdays: string[] | null }) =>
  orderDeliveryDays({ frequencyKey: f.key, weekdays: f.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });

export async function getTrialSettings(orgId?: string | null, foodCategory = "tiffin"): Promise<TrialSettings> {
  const [row] = await db
    .select({ maxDays: trialSettings.maxDays, minUnits: trialSettings.minUnits, key: deliveryFrequencies.key, weekdays: deliveryFrequencies.weekdays, active: deliveryFrequencies.active })
    .from(trialSettings)
    .leftJoin(deliveryFrequencies, eq(deliveryFrequencies.id, trialSettings.deliveryFrequencyId))
    // A client's own row wins; otherwise the app-wide row. Admin saves from
    // /dashboard, where no org resolves, so the app-wide row is usually the only one.
    .where(and(eq(trialSettings.foodCategory, foodCategory), orgId ? or(eq(trialSettings.organizationId, orgId), isNull(trialSettings.organizationId)) : isNull(trialSettings.organizationId)))
    .orderBy(asc(sql`${trialSettings.organizationId} is null`))
    .limit(1);
  if (!row?.key || !row.active || row.maxDays == null) return OFF;
  return { frequencyKey: row.key, weekdays: frequencyDays({ key: row.key, weekdays: row.weekdays }), maxDays: row.maxDays, minUnits: row.minUnits };
}

/** Both null turns trials off, and clears the minimum with it. */
export async function setTrialSettings(
  input: { frequencyKey: string | null; maxDays: number | null; minUnits?: number | null },
  orgId?: string | null,
  foodCategory = "tiffin",
): Promise<void> {
  let values: { deliveryFrequencyId: bigint | null; maxDays: number | null; minUnits: number | null } = { deliveryFrequencyId: null, maxDays: null, minUnits: null };
  if (input.frequencyKey != null && input.maxDays != null) {
    const [f] = await db.select({ id: deliveryFrequencies.id, key: deliveryFrequencies.key, weekdays: deliveryFrequencies.weekdays })
      .from(deliveryFrequencies)
      .where(and(eq(deliveryFrequencies.key, input.frequencyKey), eq(deliveryFrequencies.foodCategory, foodCategory), eq(deliveryFrequencies.active, true)))
      .limit(1);
    if (!f) throw new ValidationError("Pick an active delivery frequency");
    const category = (await foodCategoryRef({ fresh: true })).find((c) => c.key === foodCategory);
    const template = TEMPLATES[category?.template ?? "tiffin"];
    if (template.ordering === "quantity") {
      const app = await getAppSettings();
      const { max } = weeklyLimits(category ?? { minUnitsPerWeek: null, maxUnitsPerWeek: null }, template, app);
      if (!Number.isInteger(input.maxDays) || input.maxDays < 1 || input.maxDays > max) throw new ValidationError(`Max meals must be 1 to ${max} for this food category`);
    } else assertTrialMax(input.maxDays, frequencyDays(f));
    const minUnits = input.minUnits ?? null;
    if (minUnits != null && (!Number.isInteger(minUnits) || minUnits < 1 || minUnits > input.maxDays)) throw new ValidationError("The trial minimum can't be above the maximum");
    // The day pickers floor at 1 and cannot carry a minimum, so a days trial would fail at checkout.
    if (minUnits != null && template.ordering === "days") throw new ValidationError("Trial minimums are for meal categories");
    values = { deliveryFrequencyId: f.id, maxDays: input.maxDays, minUnits };
  }
  const [row] = await db.select({ publicId: trialSettings.publicId }).from(trialSettings).where(and(forOrg(orgId), eq(trialSettings.foodCategory, foodCategory))).limit(1);
  if (row) await trialSettingsEntity.update(row.publicId, values);
  else await trialSettingsEntity.create({ ...values, foodCategory, organizationId: orgId ?? null });
}
