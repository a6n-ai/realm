import { describe, expect, it } from "vitest";
import { auth } from "./index";

describe("auth config for Workers", () => {
  it("keeps rate-limit counters in memory off Workers (next dev, tests)", () => {
    expect(auth.options.rateLimit?.storage).toBe("memory");
  });

  it("trusts exactly one edge-set IP header (cf-connecting-ip)", () => {
    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual(["cf-connecting-ip"]);
  });
});
