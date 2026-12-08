// Plan builder rules, from the Figma "Developer note — checkout handoff".
// To confirm with the owner: the part-day meal options, the Monday–Saturday week and the 9:00 PM
// cut-off are carried over from Aklé as assumptions.

export const TIME_ZONE = "Asia/Dubai";
export const CUTOFF_HOUR = 21;

export const PORTIONS = [
  { id: "small", label: "Small", kcal: "1,785" },
  { id: "medium", label: "Medium", kcal: "2,100" },
  { id: "large", label: "Large", kcal: "2,415" },
] as const;
export type PortionId = (typeof PORTIONS)[number]["id"];

export const MEAL_OPTIONS = [
  { id: "full", label: "Full day · 5 meals", short: "Full day" },
  { id: "bld", label: "Breakfast, lunch + dinner", short: "Breakfast, lunch + dinner" },
  { id: "ld-snacks", label: "Lunch, dinner + 2 snacks", short: "Lunch, dinner + 2 snacks" },
  { id: "ld", label: "Lunch + dinner", short: "Lunch + dinner" },
] as const;
export type MealsId = (typeof MEAL_OPTIONS)[number]["id"];

export const DURATIONS = [
  { days: 3, note: "Trial" },
  { days: 6, note: "1 week, Mon–Sat" },
  { days: 26, note: "1 month, Mon–Sat" },
  { days: 52, note: "2 months, Mon–Sat" },
] as const;

/**
 * AED per day. The workbook only prices the full day (5 meals) per portion.
 * TODO(owner): price the part-day options. Until then they cost the same as a full day.
 */
export function dayPrice(prices: Record<"S" | "M" | "L", number>, portion: PortionId, meals: MealsId): number {
  void meals;
  return prices[TIER_OF[portion]];
}

const TIER_OF = { small: "S", medium: "M", large: "L" } as const satisfies Record<PortionId, "S" | "M" | "L">;

// Dates are UTC-midnight Date objects standing for a calendar day in Dubai.
const DAY = 86_400_000;
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const isDeliveryDay = (d: Date) => d.getUTCDay() !== 0;
export const toIso = (d: Date) => d.toISOString().slice(0, 10);
export const fromIso = (s: string) => new Date(`${s}T00:00:00Z`);

/** Today in Dubai, and the earliest first delivery for an order placed now. */
export function startWindow(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const today = fromIso(`${parts.year}-${parts.month}-${parts.day}`);
  // Before the cut-off we can cook for tomorrow; after it, the day after.
  let earliest = addDays(today, Number(parts.hour) < CUTOFF_HOUR ? 1 : 2);
  while (!isDeliveryDay(earliest)) earliest = addDays(earliest, 1);
  return { today, earliest };
}

/** The date of the last of `days` deliveries, counting Monday to Saturday from `start`. */
export function lastDelivery(start: Date, days: number): Date {
  let d = start;
  let left = days - (isDeliveryDay(start) ? 1 : 0);
  while (left > 0) {
    d = addDays(d, 1);
    if (isDeliveryDay(d)) left--;
  }
  return d;
}

export const formatDay = (d: Date) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
export const formatAed = (n: number) => `AED ${n.toLocaleString("en-US")}`;
