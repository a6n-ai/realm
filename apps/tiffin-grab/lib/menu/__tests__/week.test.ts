import { describe, expect, it } from "vitest";
import { dateInWeek, weekStartFor } from "../week";

describe("weekStartFor", () => {
  it("returns the Monday for tiffin, Sunday for healthy", () => {
    // 2026-11-25 is a Wednesday.
    expect(weekStartFor("2026-11-25")).toBe("2026-11-23");
    expect(weekStartFor("2026-11-25", "healthy")).toBe("2026-11-22");
  });
  it("a Sunday closes the tiffin week but opens a healthy one", () => {
    expect(weekStartFor("2026-11-22", "tiffin")).toBe("2026-11-16");
    expect(weekStartFor("2026-11-22", "healthy")).toBe("2026-11-22");
    expect(weekStartFor("2026-11-28", "healthy")).toBe("2026-11-22");
    expect(weekStartFor("2026-11-29", "healthy")).toBe("2026-11-29");
  });
});

describe("dateInWeek", () => {
  it("offsets from a Monday start by the day index", () => {
    expect(dateInWeek("2026-11-23", "mon")).toBe("2026-11-23");
    expect(dateInWeek("2026-11-23", "sun")).toBe("2026-11-29");
  });
  it("offsets from a Sunday start: sun +0, mon +1, sat +6", () => {
    expect(dateInWeek("2026-11-22", "sun")).toBe("2026-11-22");
    expect(dateInWeek("2026-11-22", "mon")).toBe("2026-11-23");
    expect(dateInWeek("2026-11-22", "sat")).toBe("2026-11-28");
  });
});
