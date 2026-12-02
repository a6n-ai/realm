import { describe, expect, it } from "vitest";
import { ROUTE_LABELS } from "../route-labels";

describe("route labels", () => {
  it("names the Merchant Center settings page", () => {
    expect(ROUTE_LABELS["google-merchant"]).toBe("Merchant Center");
  });
});
