import { describe, expect, it } from "vitest";
import { allowedExportColumns, parseExportColumns } from "../export-columns";

describe("renewals export columns", () => {
  it("drops coins without wallet:read and spend without finance:read", () => {
    const plans = parseExportColumns(null, "renewals");
    const none = allowedExportColumns(plans, { wallet: false, finance: false });
    expect(none).not.toContain("walletCoins");
    expect(none).not.toContain("totalSpent");
    expect(none).toContain("lastSpent");
    expect(allowedExportColumns(plans, { wallet: true, finance: true })).toEqual(plans);
    expect(allowedExportColumns(parseExportColumns(null, "customers"), { wallet: true, finance: false })).not.toContain("spent");
  });
});
