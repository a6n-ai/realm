/** Null means no limit. */
export type PauseLimits = { maxPauses: number | null; maxPauseDays: number | null; maxPauseStretch: number | null };

type Day = { id: string; status: string; holidayId: string | null };

// Kitchen closures are not the customer's pauses: they neither count nor break a run.
function runs(days: Day[]): Day[][] {
  const out: Day[][] = [];
  let open = false;
  for (const d of days.filter((x) => !x.holidayId)) {
    const paused = d.status === "paused";
    if (paused && !open) out.push([]);
    if (paused) out.at(-1)!.push(d);
    open = paused;
  }
  return out;
}

/** Whether pausing `targetId` passes a limit. `days` are the order's days in date order, cancelled ones left out. */
export function overPauseLimit(days: Day[], targetId: string, { maxPauses, maxPauseDays, maxPauseStretch }: PauseLimits): boolean {
  const before = runs(days).length;
  const after = runs(days.map((d) => (d.id === targetId ? { ...d, status: "paused" } : d)));
  // Only what this pause makes worse: staff may already have gone past a limit.
  if (maxPauses !== null && after.length > maxPauses && after.length > before) return true;
  if (maxPauseDays !== null && after.flat().length > maxPauseDays) return true;
  return maxPauseStretch !== null && (after.find((r) => r.some((d) => d.id === targetId))?.length ?? 0) > maxPauseStretch;
}

/** Whether resuming `targetId` splits a run into more runs than allowed. */
export function splitsOverLimit(days: Day[], targetId: string, { maxPauses }: PauseLimits): boolean {
  if (maxPauses === null) return false;
  const after = runs(days.map((d) => (d.id === targetId ? { ...d, status: "scheduled" } : d))).length;
  return after > maxPauses && after > runs(days).length;
}
