import { describe, expect, it } from "vitest";
import { cutoffMsFor } from "@foundry/commons";
import { cutoffAtFor, cutoffHourOn, type CutoffChange } from "../cutoff-hour";

const change = (fromDate: string, untilDate: string | null, hour: number, createdAt: number): CutoffChange => ({ fromDate, untilDate, hour, createdAt });

describe("cutoffHourOn", () => {
  const temp = change("2030-01-10", "2030-01-12", 12, 1);

  it("uses a change on its first and last day, and the base outside them", () => {
    expect(cutoffHourOn("2030-01-09", 18, [temp])).toBe(18);
    expect(cutoffHourOn("2030-01-10", 18, [temp])).toBe(12);
    expect(cutoffHourOn("2030-01-12", 18, [temp])).toBe(12);
    expect(cutoffHourOn("2030-01-13", 18, [temp])).toBe(18);
  });

  it("keeps a change with no end date", () => {
    expect(cutoffHourOn("2035-06-01", 18, [change("2030-01-10", null, 15, 1)])).toBe(15);
  });

  it("lets the newest change win where two overlap, whatever their order", () => {
    const newer = change("2030-01-11", "2030-01-11", 9, 2);
    expect(cutoffHourOn("2030-01-11", 18, [temp, newer])).toBe(9);
    expect(cutoffHourOn("2030-01-11", 18, [newer, temp])).toBe(9);
    expect(cutoffHourOn("2030-01-12", 18, [temp, newer])).toBe(12);
  });

  it("keeps hour 0", () => {
    expect(cutoffHourOn("2030-01-10", 18, [change("2030-01-10", null, 0, 1)])).toBe(0);
  });
});

describe("cutoffAtFor", () => {
  it("is the resolved hour the day before, in the app timezone", () => {
    const settings = { baseCutoffHour: 18, timezone: "America/Toronto", cutoffChanges: [change("2030-01-10", null, 12, 1)], weekly: null };
    expect(cutoffAtFor("2030-01-09", settings)).toBe(cutoffMsFor("2030-01-09", 18, "America/Toronto"));
    expect(cutoffAtFor("2030-01-10", settings)).toBe(cutoffMsFor("2030-01-10", 12, "America/Toronto"));
  });
});

describe("weekly cutoff", () => {
  const weekly = { baseCutoffHour: 23, cutoffChanges: [], timezone: "America/Toronto", weekly: { weekday: "thu" as const, hour: 18 } };
  const thu10 = cutoffMsFor("2026-12-11", 18, "America/Toronto");

  it("closes the whole Monday to Sunday week on the Thursday before", () => {
    for (const d of ["2026-12-14", "2026-12-17", "2026-12-20"]) expect(cutoffAtFor(d, weekly)).toBe(thu10);
    expect(cutoffAtFor("2026-12-21", weekly)).toBe(cutoffMsFor("2026-12-18", 18, "America/Toronto"));
    expect(cutoffAtFor("2026-12-13", weekly)).toBe(cutoffMsFor("2026-12-04", 18, "America/Toronto"));
  });

  it("ignores dated hour changes", () => {
    expect(cutoffAtFor("2026-12-14", { ...weekly, cutoffChanges: [change("2026-12-14", null, 2, 1)] })).toBe(thu10);
  });
});
