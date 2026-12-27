import { daysBetween, isoToUtcDate, mondayOfIso } from "@foundry/commons/util/dates";

export type Grain = "daily" | "weekly" | "monthly";
export const grainFor = (from: string, to: string): Grain => {
  const days = daysBetween(from, to);
  return days < 62 ? "daily" : days < 186 ? "weekly" : "monthly";
};

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Sums per-day rows into the range's grain. `period` is the chart's x label. Pass every day of the range. */
export function bucketDays<K extends string>(rows: ({ day: string } & Record<NoInfer<K>, number>)[], keys: readonly K[], from: string, to: string): ({ period: string } & Record<K, number>)[] {
  const grain = grainFor(from, to);
  const out = new Map<string, Record<K, number>>();
  for (const r of rows) {
    const key = grain === "daily" ? r.day : grain === "weekly" ? mondayOfIso(r.day) : r.day.slice(0, 7);
    const sum = out.get(key) ?? (Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>);
    for (const k of keys) sum[k] = Math.round((sum[k] + r[k]) * 100) / 100;
    out.set(key, sum);
  }
  return [...out].map(([key, sum]) => ({ period: grain === "monthly" ? MONTH.format(isoToUtcDate(`${key}-01`)) : DAY.format(isoToUtcDate(key)), ...sum }));
}
