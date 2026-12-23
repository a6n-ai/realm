import { seal } from "@foundry/commons/secret-box";
import { keyMode, secretHint, stripeKeysError } from "@foundry/payments/stripe/config";
import type { TestPaymentConfig } from "./test-payment-config";

const NAMES = ["STRIPE_TEST_SECRET_KEY", "STRIPE_TEST_PUBLISHABLE_KEY", "STRIPE_TEST_WEBHOOK_SECRET", "INTEGRATIONS_ENCRYPTION_KEY"] as const;

/**
 * The Stripe plugin config the app would hold after connecting a test account, written directly: connecting through the
 * app creates a webhook endpoint at Stripe, and the e2e webhooks come from `stripe listen` instead. Test keys only.
 */
export function testStripeConfig(env: Record<string, string | undefined>, accountId: string) {
  const [secretKey, publishableKey, webhook, masterKey] = NAMES.map((name) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is not set`);
    return value;
  }) as [string, string, string, string];
  const bad = stripeKeysError(secretKey, publishableKey);
  if (bad || keyMode(secretKey) !== "test") throw new Error(`Only Stripe test keys are allowed here${bad ? `: ${bad}` : ""}`);
  return {
    installed: true,
    secretKey: seal(secretKey, masterKey, "stripe.secretKey"),
    secretKeyHint: secretHint(secretKey),
    publishableKey,
    webhookEndpointId: "we_stripe_listen",
    webhookSecret: seal(webhook, masterKey, "stripe.webhookSecret"),
    accountId,
    livemode: false,
    connectedAt: Date.now(),
  };
}

const CARD = { id: "stripe", kind: "online", label: "Card", taxes: [], enabled: true };

export function withCardMethod(current: TestPaymentConfig | null): TestPaymentConfig {
  const methods = current?.methods ?? [];
  return {
    ...current,
    methods: methods.some((m) => m.id === "stripe") ? methods.map((m) => (m.id === "stripe" ? { ...m, enabled: true } : m)) : [...methods, CARD],
  };
}
