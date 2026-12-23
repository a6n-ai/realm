// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

const stripeScript = () => document.querySelector('script[src*="js.stripe.com"]');
const tick = () => new Promise((r) => setTimeout(r, 50));

describe("Stripe.js loading", () => {
  it("importing the card form injects no js.stripe.com script", async () => {
    await import("@/components/payments/card-pay");
    await tick();
    expect(stripeScript()).toBeNull();
  });

  it("control: the main stripe-js entry does inject on import", async () => {
    await import("@stripe/stripe-js");
    await tick();
    expect(stripeScript()).not.toBeNull();
  });
});
