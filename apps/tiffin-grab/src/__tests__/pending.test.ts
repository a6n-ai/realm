import { describe, expect, it } from "vitest";
import { pendingMsFor } from "../pending";

describe("pendingMsFor", () => {
  it("never shows a skeleton for a search-only change", () => {
    expect(pendingMsFor(false, "/dashboard/orders", "/dashboard/orders")).toBe(Infinity);
  });
  it("keeps the old page up between dashboard pages", () => {
    expect(pendingMsFor(true, "/dashboard/analytics/overview", "/dashboard/analytics/customers")).toBe(Infinity);
    expect(pendingMsFor(true, "/dashboard", "/dashboard/customers")).toBe(Infinity);
  });
  it("shows the skeleton after a short wait when entering the dashboard or moving elsewhere", () => {
    expect(pendingMsFor(true, "/login", "/dashboard")).toBe(150);
    expect(pendingMsFor(true, undefined, "/dashboard/customers")).toBe(150);
    expect(pendingMsFor(true, "/me", "/me/account")).toBe(150);
    expect(pendingMsFor(true, "/dashboard/customers", "/dashboardx")).toBe(150);
  });
});
