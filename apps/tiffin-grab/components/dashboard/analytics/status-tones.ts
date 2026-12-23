import type { Tone } from "./chart-math";

// Good green, bad red, needs action amber, neutral muted, in-between the non-orange categorical slots.
export const ORDER_TONE: Record<string, Tone> = {
  active: "success",
  pending: "warning",
  waitlisted: "c3",
  paused: "c4",
  cancelled: "destructive",
  completed: "muted",
};

export const DELIVERY_TONE: Record<string, Tone> = {
  scheduled: "success",
  paused: "c4",
  skipped: "warning",
  cancelled: "destructive",
};
