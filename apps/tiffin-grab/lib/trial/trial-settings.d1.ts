import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { TrialSettings } from "./schedule";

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
