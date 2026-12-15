/** Activity note that marks a holiday-closed day staff wrote off instead of placing. */
export const HOLIDAY_DISMISSED_NOTE = "Holiday day dismissed:";

export const isCustomerPaused = (row: { status: string; holidayId: string | bigint | null }): boolean =>
  row.status === "paused" && row.holidayId == null;

/** Lapsed from a pause AND no route stop: a day staff re-opened and routed, then held, still waits for the truck. */
export function isLapsedPause(
  row: { status: string; deliveryDate: string; routeSyncedAt: number | null },
  lapsed: ReadonlySet<string> | undefined,
): boolean {
  return row.status === "skipped" && row.routeSyncedAt == null && !!lapsed?.has(row.deliveryDate);
}
