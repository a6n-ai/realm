import { existsSync, readFileSync } from "node:fs";
import { e2ePlanStart } from "../../db/test-dates";

/** The seeded e2e customer's plan (scripts/seed-e2e-plan.ts) runs 4 weeks, Mon to Fri, from the Monday setup wrote to e2e/.auth/seed.json. */
function planStart(): string {
  const file = "e2e/.auth/seed.json";
  if (existsSync(file)) return (JSON.parse(readFileSync(file, "utf8")) as { planStart: string }).planStart;
  return e2ePlanStart();
}
export const PLAN_START = planStart();

/** The seeded week a spec may change: both builds run against one database, so each takes its own. */
export const weekFor = (project: string) => (project.endsWith("-start") ? 1 : 0);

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
