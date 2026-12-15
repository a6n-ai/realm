import { todayFor } from "@/lib/dates/order-today";
import { earliestPlanStart, frequencyStartDays, planStartDays } from "@/lib/dates/start-date";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import type { WizardSelections } from "@/lib/wizard/selections";
import type { TrialSettings } from "@/lib/trial/schedule";

/** A trial is offered only with a day cap and at least one weekday. */
export const trialFrom = (t: Pick<TrialSettings, "maxDays" | "weekdays">) =>
  t.maxDays != null && t.maxDays >= 1 && t.weekdays.length > 0 ? { maxDays: t.maxDays, weekdays: t.weekdays } : null;

/** The picks with the first start date the plan may take (after `earliestStart`, never a holiday). */
export function withFirstStart(client: ClientCatalogSnapshot, base: WizardSelections, today: Date, earliestStart: string | null, holidayDates: string[]): WizardSelections {
  const plan = client.plans.find((p) => p.key === base.planKey);
  if (!plan) return base;
  const freq = client.frequencies.find((f) => f.key === base.frequencyKey);
  const from = todayFor(today, client, plan.foodCategory);
  return { ...base, startDate: earliestPlanStart(from, freq ? frequencyStartDays(freq) : planStartDays(plan.allowedStartDays), earliestStart, new Set(holidayDates)) };
}
