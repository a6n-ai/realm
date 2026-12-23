import { parseIsoDateUtc } from "@foundry/commons";
import { DAY_NAMES } from "@foundry/commons/util/dates";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { isQuantityOrder } from "@/lib/orders/ordering";

type TripRow = {
  delivery: { tiffinUnits: number; deliveryDate: string; coversDates: string[] | null };
  order: { ordering: "days" | "quantity"; persons: number };
};

export const dayName = (iso: string) => DAY_NAMES[parseIsoDateUtc(iso).getUTCDay()]!;

export type TripDetail = {
  covered: string[];
  units: number;
  /** Tiffins beyond one per person: what makes the stop take longer at the door. */
  extraTiffins: number;
  coverage: string | null;
  /** One "Tue: Dal, Rice" line per covered day; null unless the trip carries several days. */
  dishLines: string[];
};

/** Coverage is worth telling the driver whenever the stop is more than one tiffin per person.
 * `doubledDates` calls out a day carrying a moved-in tiffin on top of its own — e.g. "(Fri x2)" —
 * since "5 tiffins" alone hides that one box needs double the portion for that day. */
export function coverageLine(covered: string[], units: number, doubledDates: readonly string[] = []): string {
  const days = covered.length > 1 ? `Covers ${covered.map(dayName).join(" + ")} · ` : "";
  const counts = new Map<string, number>();
  for (const d of doubledDates) counts.set(d, (counts.get(d) ?? 0) + 1);
  const flags = [...counts.entries()].map(([date, extra]) => `${dayName(date)} x${extra + 1}`);
  const flag = flags.length ? ` (${flags.join(", ")})` : "";
  return `${days}${units} tiffin${units === 1 ? "" : "s"}${flag}`;
}

/** The stop's notes: unit (the geocoded address leaves it out), the label's driver note, then coverage and dishes. */
export function stopNotes(unit: string | null | undefined, driverNote: string | null, trip: Pick<TripDetail, "coverage" | "dishLines">): string {
  return [unit?.trim() && `Unit ${unit.trim()}`, driverNote, trip.coverage, ...trip.dishLines].filter(Boolean).join("\n");
}

export function tripDetail(row: TripRow, extraDates: readonly string[] = []): Omit<TripDetail, "dishLines"> {
  const units = row.delivery.tiffinUnits;
  // A meal plan counts meals: they ride one stop and none of them is an extra tiffin.
  if (isQuantityOrder(row.order)) return { covered: [row.delivery.deliveryDate], units, extraTiffins: 0, coverage: `${units} meal${units === 1 ? "" : "s"}` };
  const covered = coveredDates(row.delivery);
  const extraTiffins = Math.max(0, units - row.order.persons);
  return { covered, units, extraTiffins, coverage: covered.length > 1 || extraTiffins > 0 ? coverageLine(covered, units, extraDates) : null };
}
