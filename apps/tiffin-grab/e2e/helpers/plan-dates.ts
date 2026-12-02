import { nextMondayIso } from "../../db/test-dates";

/** The seeded e2e customer's plan (scripts/seed-e2e-plan.ts) starts on the Monday after the suite was set up and runs 4 weeks, Mon to Fri. */
export const PLAN_START = nextMondayIso();

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** "Tuesday, September 29": the aria-label start of a day button. */
export const longDay = (iso: string) => fmt(iso, { weekday: "long", month: "long", day: "numeric" });

/** "Tue, Sep 29": how a trip's date reads in a block or a button. */
export const shortDay = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric" });

/** A regex source for a string, to build locators from formatted dates. */
export const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
