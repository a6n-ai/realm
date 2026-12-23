import { addDays, isDeliveryDay, startWindow, toIso } from "./plan-builder";
import { cutoffAt } from "./orders/schedule";
import { type BusinessRules, DEFAULT_RULES } from "./rules";

/** The next order cut-off still ahead of `now`, and the delivery day it closes. Non-delivery days are skipped. */
export function nextCutoff(now: Date, rules: BusinessRules = DEFAULT_RULES): { at: number; forDay: Date } {
  const { today } = startWindow(now, rules);
  for (let day = addDays(today, 1); ; day = addDays(day, 1)) {
    if (isDeliveryDay(day, rules) && cutoffAt(toIso(day), rules) > now.getTime()) return { at: cutoffAt(toIso(day), rules), forDay: day };
  }
}

/** "3h 12m", "45m", "1d 4h"; under a minute reads "<1m". */
export function formatCountdown(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "<1m";
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d > 0) return `${d}d ${h}h`;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Whether the business delivers on the calendar day `now` falls in. */
export const isDeliveryToday = (now: Date, rules: BusinessRules = DEFAULT_RULES) => isDeliveryDay(startWindow(now, rules).today, rules);

/** A whole hour as people read it: 21 is "9:00 PM". */
export const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12}:00 ${hour >= 12 ? "PM" : "AM"}`;
