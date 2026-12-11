import { afterEach, describe, expect, it, vi } from "vitest";
import { RELAY_BUSY, relayFailure } from "./campaign-errors";

afterEach(() => vi.restoreAllMocks());

describe("relayFailure", () => {
  it("turns a Relay code into the words for the operator", () => {
    expect(relayFailure(new Error("invalid schedule"))).toBe("Pick a time within the next year, not in the past.");
    expect(relayFailure(new Error("campaign not editable"))).toMatch(/Only draft campaigns/);
  });

  it("never shows a code it does not know, and logs it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(relayFailure(new Error("db exploded: secret detail"))).toBe(RELAY_BUSY);
    expect(relayFailure("nope")).toBe(RELAY_BUSY);
    expect(log).toHaveBeenCalledTimes(2);
  });
});
