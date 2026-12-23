import { dateTimeFormat } from "@foundry/commons/util/intl-format";

function zoneOffsetMs(ms: number, timezone: string): number {
  const p = Object.fromEntries(
    dateTimeFormat("en-CA", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

export function localMidnightMs(nowMs: number, timezone: string): number {
  const local = new Date(nowMs + zoneOffsetMs(nowMs, timezone));
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  // Offset at the midnight itself, not at `now`: they differ on the day the clocks change.
  const guess = wall - zoneOffsetMs(wall, timezone);
  return wall - zoneOffsetMs(guess, timezone);
}

export function lastBoundary(nowMs: number, timezone: string, windowEdgesMs: number[]): number {
  return windowEdgesMs.reduce((m, e) => (e <= nowMs && e > m ? e : m), localMidnightMs(nowMs, timezone));
}

/** The next local midnight after `nowMs`. Stepping 36 h from a midnight always lands mid-next-day, even across a clock change. */
export function nextLocalMidnightMs(nowMs: number, timezone: string): number {
  return localMidnightMs(localMidnightMs(nowMs, timezone) + 36 * 3600_000, timezone);
}

const FOLLOW_UP_AFTER_MS = 90_000;

export function nextSiteAt(nowMs: number, timezone: string, futureEdgesMs: number[], followUp: { requestedAt?: number; followedUp?: number }): number {
  const times = [nextLocalMidnightMs(nowMs, timezone), ...futureEdgesMs.filter((e) => e > nowMs)];
  const { requestedAt, followedUp } = followUp;
  if (requestedAt != null && requestedAt > (followedUp ?? 0)) times.push(requestedAt + FOLLOW_UP_AFTER_MS);
  return Math.min(...times);
}

