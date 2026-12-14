import { addDays, fromIso, toIso } from "../../../lib/plan-builder";

export const shift = (iso: string, days: number) => toIso(addDays(fromIso(iso), days));
export const mondayOf = (iso: string) => shift(iso, -((fromIso(iso).getUTCDay() + 6) % 7));
export const part = (iso: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(fromIso(iso));
export const shortDate = (iso: string) => part(iso, { day: "numeric", month: "short" });

export const shiftMonth = (month: string, by: number) => {
  const d = fromIso(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return toIso(d).slice(0, 7);
};

/** Monday first, padded to whole weeks. */
export function monthCells(month: string) {
  const start = mondayOf(`${month}-01`);
  const cells = Array.from({ length: 42 }, (_, i) => shift(start, i));
  return cells[35]!.startsWith(month) ? cells : cells.slice(0, 35);
}
