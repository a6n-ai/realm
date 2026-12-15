import { parseIsoDateUtc } from "@foundry/commons";
import { DAY_NAMES } from "@foundry/commons/util/dates";
import { extraTiffinLabelAt } from "@/lib/deliveries/delivery-extras.pure";

/** Swaps of one trip that apply to one eating day; NULL for_date means the trip's own date. */
export function swapsForDay<T extends { deliveryId: bigint | string | null; forDate: string | null }>(
  swaps: T[],
  delivery: { id: bigint | string; deliveryDate: string },
  date: string,
): T[] {
  return swaps.filter((s) => s.deliveryId === delivery.id && (s.forDate ?? delivery.deliveryDate) === date);
}

// Under the pool size (10) so the other loaders on the labels page still get connections.
export const ROW_CONCURRENCY = 6;

/** What prints for one tiffin: "For Tue" on a trip carrying several eating days, plus "Extra · Oct 7" on a moved-in repeat; null if neither. */
export function forLabelFor(
  moves: Parameters<typeof extraTiffinLabelAt>[0],
  covered: readonly string[],
  forDate: string,
  nth: number,
): string | null {
  const extraLabel = extraTiffinLabelAt(moves, forDate, nth);
  return [covered.length > 1 ? `For ${DAY_NAMES[parseIsoDateUtc(forDate).getUTCDay()]}` : null, extraLabel]
    .filter(Boolean).join(" · ") || null;
}
