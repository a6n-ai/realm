import { describe, expect, it } from "vitest";
import { formatCountdown, nextCutoff, nextWeeklyCutoff, weeklyCutoffLabel } from "../cutoff";

const TZ = "America/Toronto"; // UTC-4 in July

describe("nextCutoff", () => {
  it("counts to today's cutoff before it passes", () => {
    const now = Date.parse("2026-07-14T14:30:00Z"); // 10:30 local
    expect(nextCutoff(now, 18, TZ)).toEqual({ ms: 7.5 * 3600_000, today: true });
  });

  it("rolls to tomorrow once today's cutoff has passed", () => {
    const now = Date.parse("2026-07-14T23:00:00Z"); // 19:00 local
    expect(nextCutoff(now, 18, TZ)).toEqual({ ms: 23 * 3600_000, today: false });
  });

  it("treats the cutoff minute itself as passed", () => {
    const now = Date.parse("2026-07-14T22:00:00Z"); // 18:00 local
    expect(nextCutoff(now, 18, TZ).today).toBe(false);
  });
});

describe("formatCountdown", () => {
  it("ticks h:mm:ss, then m:ss under an hour", () => {
    expect(formatCountdown(3 * 3600_000 + 2 * 60_000 + 9_000)).toBe("3h 02m");
    expect(formatCountdown(42 * 60_000 + 5_000)).toBe("42m");
    expect(formatCountdown(30_000)).toBe("<1m");
    expect(formatCountdown(-1)).toBe("<1m");
  });
  it("short form for the admin clock card: unpadded, minutes dropped from 10h and on the hour", () => {
    expect(formatCountdown(2 * 3600_000 + 5 * 60_000, true)).toBe("2h 5m");
    expect(formatCountdown(3 * 3600_000, true)).toBe("3h");
    expect(formatCountdown(15 * 3600_000 + 30 * 60_000, true)).toBe("15h");
    expect(formatCountdown(40 * 60_000, true)).toBe("40m");
    expect(formatCountdown(30_000, true)).toBe("<1m");
  });
});

describe("weekly cutoff", () => {
  const thu18 = { weekday: "thu", hour: 18 } as const;
  // Sun Dec 13 2026 14:00 Toronto (19:00Z): the next Thursday 6 pm is 4 days and 4 hours away.
  it("counts to the next weekday and hour", () => {
    const { ms } = nextWeeklyCutoff(Date.UTC(2026, 11, 13, 19), thu18, "America/Toronto");
    expect(ms).toBe((4 * 24 + 4) * 3600_000);
    expect(formatCountdown(ms)).toBe("4d 4h");
  });
  it("rolls to next week once the hour has passed", () => {
    const { ms } = nextWeeklyCutoff(Date.UTC(2026, 11, 10, 23, 30), thu18, "America/Toronto");
    expect(ms / 3600_000).toBeCloseTo(7 * 24 - 0.5);
  });
  it("labels it", () => expect(weeklyCutoffLabel(thu18)).toBe("Thursday 6:00 pm"));
});
