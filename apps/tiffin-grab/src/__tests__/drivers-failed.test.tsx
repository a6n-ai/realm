import { describe, expect, it } from "vitest";
import { DriversFailed } from "../components/drivers-failed";

describe("drivers tab errors", () => {
  it("passes a refusal up instead of drawing the retry card", () => {
    const refusal = new Error("NEXT_FORBIDDEN");
    expect(() => DriversFailed({ error: refusal, reset: () => {} })).toThrow(refusal);
  });
  it("draws the retry card for any other failure", () => {
    expect(DriversFailed({ error: new Error("boom"), reset: () => {} })).toBeTruthy();
  });
});
