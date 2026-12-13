import { afterEach, describe, expect, it, vi } from "vitest";
import { RELAY_BUSY, relayFailure } from "./campaign-errors";

afterEach(() => vi.restoreAllMocks());

describe("relayFailure", () => {
  it("turns a Relay code into the words for the operator", () => {
    expect(relayFailure(new Error("invalid schedule"))).toBe("Pick a time within the next year, not in the past.");
    expect(relayFailure(new Error("campaign not editable"))).toMatch(/Only draft campaigns/);
  });

  it("says what a campaign that is not ready is missing", () => {
    expect(relayFailure(new Error("campaign not ready: unsubscribe_missing, postal_address_missing"))).toBe(
      "This campaign is not ready to send. Add {{unsubscribe_url}} to the email as the unsubscribe link. Add your postal address in Relay settings.",
    );
    expect(relayFailure(new Error("campaign not ready: something_new"))).toBe("This campaign is not ready to send. Check the sender, subject, message and audience.");
  });

  it("never shows a code it does not know, and logs it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(relayFailure(new Error("db exploded: secret detail"))).toBe(RELAY_BUSY);
    expect(relayFailure("nope")).toBe(RELAY_BUSY);
    expect(log).toHaveBeenCalledTimes(2);
  });
});
