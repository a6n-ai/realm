import { ValidationError } from "@foundry/commons";
import { describe, expect, it } from "vitest";
import { assertFiniteFollowUp, LOST_REASON_LABELS, LOST_REASON_OPTIONS } from "../lost-reason.d1";

describe("lost-reason.d1", () => {
  it("exposes every lost reason option and label", () => {
    expect(LOST_REASON_OPTIONS.map((o) => o.value)).toEqual([
      "price",
      "out_of_zone",
      "no_response",
      "chose_competitor",
      "not_ready",
      "other",
      "asked_to_stop",
    ]);
    expect(LOST_REASON_LABELS.asked_to_stop).toBe("Asked to stop");
  });

  it("accepts null/undefined/finite follow-up timestamps and rejects NaN or Infinity", () => {
    expect(() => assertFiniteFollowUp(null)).not.toThrow();
    expect(() => assertFiniteFollowUp(undefined)).not.toThrow();
    expect(() => assertFiniteFollowUp(1_700_000_000_000)).not.toThrow();
    expect(() => assertFiniteFollowUp(Number.NaN)).toThrow(ValidationError);
    expect(() => assertFiniteFollowUp(Number.POSITIVE_INFINITY)).toThrow(ValidationError);
  });
});
