import { describe, expect, it } from "vitest";
import { trustedIpHeaders } from "./platform";

describe("trustedIpHeaders", () => {
  it("trusts only cf-connecting-ip", () => {
    expect(trustedIpHeaders()).toEqual(["cf-connecting-ip"]);
  });
});
