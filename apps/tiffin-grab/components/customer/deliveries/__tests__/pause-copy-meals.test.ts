import { describe, expect, it } from "vitest";
import { resumeLine } from "../pause-copy";

describe("resumeLine", () => {
  const closed = [{ date: "2026-09-27", holidayName: "X", placed: true }];
  it("names what a holiday pushed to the end", () => {
    expect(resumeLine([], closed)).toContain("Your tiffin was added to the end of your plan.");
    expect(resumeLine([], closed, "meal")).toContain("Your delivery was added to the end of your plan.");
    expect(resumeLine([], [{ ...closed[0]!, placed: false }], "meal")).toContain("We will place your delivery on a new day.");
  });
});
