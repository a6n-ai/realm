import { cutoffMsFor } from "@foundry/commons";

export type CutoffChange = { fromDate: string; untilDate: string | null; hour: number; createdAt: number };
export type CutoffSettings = { baseCutoffHour: number; cutoffChanges: readonly CutoffChange[]; timezone: string };

/** The cutoff hour for a delivery date: the newest change covering it, else the base hour. */
export function cutoffHourOn(date: string, base: number, changes: readonly CutoffChange[]): number {
  let newest: CutoffChange | undefined;
  for (const c of changes) {
    if (c.fromDate <= date && (c.untilDate == null || c.untilDate >= date) && (!newest || c.createdAt >= newest.createdAt)) newest = c;
  }
  return newest?.hour ?? base;
}

export const cutoffAtFor = (date: string, s: CutoffSettings): number =>
  cutoffMsFor(date, cutoffHourOn(date, s.baseCutoffHour, s.cutoffChanges), s.timezone);
