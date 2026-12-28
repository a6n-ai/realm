import { describe, expect, it } from "vitest";
import type { PaymentConfig } from "@foundry/payments";
import { paymentStatuses, pluginAt } from "@/lib/plugins";

const method = (id: string, enabled: boolean) => ({ id, kind: id === "stripe" ? "online" : "manual", enabled, label: id, taxes: [] });
const cfg = (methods: ReturnType<typeof method>[], defaultMethodId?: string) => ({ methods, defaultMethodId }) as PaymentConfig;
const connected = { installed: true, statusLabel: "Connected · Live" };

describe("paymentStatuses", () => {
  it("shows a way to pay as installed only while customers can use it", () => {
    const s = paymentStatuses(cfg([method("cash", true), method("etransfer", false), method("stripe", true)], "cash"), connected);
    expect(s.cash).toEqual({ installed: true, statusLabel: "On · Default" });
    expect(s.etransfer).toEqual({ installed: false });
    expect(s.stripe).toEqual(connected);
  });

  it("says when Stripe has keys but takes no cards, and offers set up when it has none", () => {
    expect(paymentStatuses(cfg([method("stripe", false)]), connected).stripe).toEqual({ installed: true, statusLabel: "Connected · not on at checkout" });
    expect(paymentStatuses(cfg([]), { installed: true, statusLabel: "Installed · not connected" }).stripe).toEqual({ installed: false });
    expect(paymentStatuses(cfg([]), undefined).stripe).toEqual({ installed: false });
  });
});

it("knows which plugin a settings page belongs to", () => {
  expect(pluginAt("/dashboard/settings/payments/stripe")?.label).toBe("Stripe");
  expect(pluginAt("/dashboard/settings/meta-pixel/")?.label).toBe("Meta Pixel");
  expect(pluginAt("/dashboard/settings/payments/checkout-rules")).toBeUndefined();
});
