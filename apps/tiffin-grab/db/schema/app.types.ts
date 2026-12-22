
export type SupportHours = {
  /** Index 0 = Sunday (JS `getDay`). null = no support that day. */
  days: (DayHours | null)[];
  /** Usual time to a first reply, in hours. null = not promised. */
  replyWithinHours: number | null;
};

export type DayHours = { open: string; close: string };
