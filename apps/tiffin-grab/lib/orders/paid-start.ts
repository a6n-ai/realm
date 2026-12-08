import { isCutoffPassed } from "@/lib/dates/cutoff";
import { cutoffAtFor, type CutoffSettings } from "@/lib/settings/cutoff-hour";
import { parseIsoDateUtc, zonedDateIso } from "@foundry/commons";
import { earliestPlanStart, firstStartOnOrAfter, validateStartDate } from "@/lib/dates/start-date";
import { assertTrialStart, earliestTrialIso } from "@/lib/trial/schedule";
import { utcIso } from "@foundry/commons/util/dates";

type PaidStartInput = {
  chosen: string;
  allowedStartDays: string[];
  trialSendDays: string[] | null;
  todayBase: Date;
  closed: Set<string>;
};

// The validators throw on a start that can no longer be booked.
function chosenStillBookable(i: PaidStartInput): boolean {
  try {
    if (i.trialSendDays) assertTrialStart(i.chosen, i.trialSendDays, i.todayBase);
    else validateStartDate(i.chosen, i.allowedStartDays, i.todayBase);
    return !i.closed.has(i.chosen);
  } catch {
    return false;
  }
}

/**
 * The start for a Stripe order that was paid after it was placed: the date the customer
 * chose while it is still bookable, else the first bookable allowed day (holidays skipped).
 */
export function paidStartDate(i: PaidStartInput): string {
  if (chosenStillBookable(i)) return i.chosen;
  // Search from the later of "chosen" and the earliest bookable day: never earlier than the customer chose.
  const later = (earliest: string) => (i.chosen > earliest ? i.chosen : earliest);
  if (i.trialSendDays) return firstStartOnOrAfter(later(earliestTrialIso(i.todayBase, i.trialSendDays)), i.trialSendDays, i.closed);
  return firstStartOnOrAfter(later(earliestPlanStart(i.todayBase, i.allowedStartDays)), i.allowedStartDays, i.closed);
}

/** The next moment the daily cutoff passes in the app timezone: today's while it is still ahead, else tomorrow's. */
export function nextCutoffMs(now: number, settings: CutoffSettings): number {
  // cutoffAtFor(d) is the cutoff on the day before d, so "today's" cutoff is cutoffAtFor(tomorrow).
  const day = parseIsoDateUtc(zonedDateIso(now, settings.timezone));
  for (;;) {
    day.setUTCDate(day.getUTCDate() + 1);
    const cut = cutoffAtFor(utcIso(day), settings);
    if (!isCutoffPassed(cut, now)) return cut;
  }
}
