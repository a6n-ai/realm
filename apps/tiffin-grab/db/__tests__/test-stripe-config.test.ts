import { randomBytes } from "node:crypto";
import { open } from "@foundry/commons/secret-box";
import { describe, expect, it } from "vitest";
import { testStripeConfig, withCardMethod } from "../test-stripe-config";

const key = randomBytes(32).toString("base64");
// Made-up keys, assembled here so no key-shaped literal sits in the repository for the secret scan to flag.
const fake = (kind: "sk" | "rk" | "pk", mode: "test" | "live") => [kind, mode, "abc123456789"].join("_");
const env = {
  STRIPE_TEST_SECRET_KEY: fake("sk", "test"),
  STRIPE_TEST_PUBLISHABLE_KEY: fake("pk", "test"),
  STRIPE_TEST_WEBHOOK_SECRET: "whsec_abc",
  INTEGRATIONS_ENCRYPTION_KEY: key,
};

describe("testStripeConfig", () => {
  it.each(["STRIPE_TEST_SECRET_KEY", "STRIPE_TEST_PUBLISHABLE_KEY", "STRIPE_TEST_WEBHOOK_SECRET", "INTEGRATIONS_ENCRYPTION_KEY"])("needs %s", (name) => {
    expect(() => testStripeConfig({ ...env, [name]: "" }, "acct_1")).toThrow(name);
  });

  it.each([
    [fake("sk", "live"), fake("pk", "live")],
    [fake("rk", "live"), fake("pk", "live")],
    [fake("sk", "test"), fake("pk", "live")],
  ])("refuses anything but test keys (%s, %s)", (secret, publishable) => {
    expect(() => testStripeConfig({ ...env, STRIPE_TEST_SECRET_KEY: secret, STRIPE_TEST_PUBLISHABLE_KEY: publishable }, "acct_1")).toThrow(/test/i);
  });

  it("seals both secrets with the app's key and marks the account as test mode", () => {
    const cfg = testStripeConfig(env, "acct_1");
    expect(cfg).toMatchObject({ installed: true, livemode: false, accountId: "acct_1", publishableKey: env.STRIPE_TEST_PUBLISHABLE_KEY });
    expect(JSON.stringify(cfg)).not.toContain(env.STRIPE_TEST_SECRET_KEY);
    expect(open(cfg.secretKey, key, "stripe.secretKey")).toBe(env.STRIPE_TEST_SECRET_KEY);
    expect(open(cfg.webhookSecret, key, "stripe.webhookSecret")).toBe(env.STRIPE_TEST_WEBHOOK_SECRET);
  });
});

describe("withCardMethod", () => {
  it("adds Card to the payment methods and keeps the others", () => {
    const out = withCardMethod({ methods: [{ id: "etransfer", kind: "manual", label: "Interac e-Transfer", taxes: [], enabled: true }] });
    expect(out.methods.map((m) => [m.id, m.enabled])).toEqual([["etransfer", true], ["stripe", true]]);
  });
  it("enables a Card method that is already there", () => {
    const out = withCardMethod({ methods: [{ id: "stripe", kind: "online", label: "Card", taxes: [], enabled: false }] });
    expect(out.methods).toEqual([{ id: "stripe", kind: "online", label: "Card", taxes: [], enabled: true }]);
  });
});
