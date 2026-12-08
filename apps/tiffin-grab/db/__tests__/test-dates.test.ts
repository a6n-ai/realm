import { describe, expect, it } from "vitest";
import { nextMondayIso } from "../test-dates";

describe("nextMondayIso", () => {
  it.each([
    ["Wednesday", "2026-12-02T05:45:00Z", "2026-12-07"],
    ["Thursday", "2026-12-03T12:00:00Z", "2026-12-07"],
    ["Sunday", "2026-12-06T23:59:00Z", "2026-12-07"],
    ["Monday (the next one, never today)", "2026-12-07T00:30:00Z", "2026-12-14"],
  ])("from a %s gives the following Monday", (_day, now, expected) => {
    expect(nextMondayIso(new Date(now))).toBe(expected);
  });
});
