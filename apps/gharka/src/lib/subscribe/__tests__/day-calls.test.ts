import { expect, test } from "vitest";
import { dayCalls } from "../day-calls";

const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));

test("more days than one call takes are split, resumes first with the latest day first", () => {
  const calls = dayCalls(days(40), ["2026-12-01", "2026-12-02"]);
  expect(calls.map((c) => [c.pause.length, c.resume.length])).toEqual([[0, 2], [31, 0], [9, 0]]);
  expect(calls[0]!.resume).toEqual(["2026-12-02", "2026-12-01"]);
  expect(calls[1]!.pause[0]).toBe("2027-01-01");
  expect(dayCalls([], [])).toEqual([]);
});
