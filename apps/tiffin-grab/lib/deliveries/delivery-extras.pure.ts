import { parseIsoDateUtc } from "@foundry/commons";

export type MoveIn = { toEatDate: string; fromEatDate: string | null };

/** NULL from date = a pooled tiffin scheduled onto this trip; undefined = no move row found. */
export function extraTiffinLabel(fromEatDate: string | null | undefined): string {
  if (fromEatDate === undefined) return "Extra";
  if (fromEatDate === null) return "Extra · pool";
  // Sits after the customer name in the Excel/labels name cell, so kept short.
  const day = parseIsoDateUtc(fromEatDate).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `Extra · ${day}`;
}

/** The tag for the nth tiffin (0-based) of one eating day on a trip; the first one is the regular tiffin. */
export function extraTiffinLabelAt(moves: MoveIn[] | undefined, forDate: string, nth: number): string | null {
  if (nth === 0) return null;
  return extraTiffinLabel((moves ?? []).filter((m) => m.toEatDate === forDate)[nth - 1]?.fromEatDate);
}
