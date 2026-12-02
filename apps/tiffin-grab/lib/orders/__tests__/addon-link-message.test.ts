import { describe, expect, it } from "vitest";
import { addonWhatsAppMessage } from "../addon-link-message";

const base = {
  fullName: "Asha Rao",
  orderRef: "SUB-ABC123",
  expiresAt: Date.UTC(2026, 11, 2, 4, 0),
  payUrl: "https://app.example.com/me/pay/pay_x",
  currency: "CAD",
  timezone: "America/Toronto",
};
const request = {
  selections: [{ key: "roti", qty: 4, pricePerTiffin: 0.5 }],
  taxes: [{ name: "HST", ratePct: 13 }],
  openTiffins: 23,
  lines: [{ label: "Roti ×4 (add-on, 23 × $0.50)", amount: 46 }],
  addonSubtotal: 46,
  taxTotal: 5.98,
  amountDue: 51.98,
  quotedAt: 0,
};

describe("addonWhatsAppMessage", () => {
  it("states the lines, tax, total, deadline in the app timezone, and the link", () => {
    const text = addonWhatsAppMessage({ ...base, request });
    expect(text).toContain("Hi Asha!");
    expect(text).toContain("*SUB-ABC123*");
    expect(text).toContain("Roti ×4 (add-on, 23 × $0.50): $46.00");
    expect(text).toContain("HST (13%): $5.98");
    expect(text).toContain("*Total: $51.98*");
    expect(text).toMatch(/Dec 1, 2026.*11:00.*EST/);
    expect(text).toContain(base.payUrl);
  });

  it("leaves the tax line out when there is no tax", () => {
    const text = addonWhatsAppMessage({ ...base, request: { ...request, taxes: [], taxTotal: 0, amountDue: 46 } });
    expect(text).not.toMatch(/HST|Tax/);
  });
});
