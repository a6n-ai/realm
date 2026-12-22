/** Days past an order's last delivery that a day may be moved to; the app setting starts on this, so nothing changes until staff edit it. */
export const DEFAULT_MOVE_WINDOW_DAYS = 30;
/** A week is the least that leaves room to move a day; the ceiling keeps the list of days a customer picks from short. */
export const MOVE_WINDOW_RANGE = { min: 7, max: 180 } as const;
