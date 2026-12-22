/**
 * Connects the local e2e D1 to a Stripe TEST account so the Stripe specs can run (`STRIPE_E2E=1`). Needs
 * STRIPE_TEST_SECRET_KEY, STRIPE_TEST_PUBLISHABLE_KEY, STRIPE_TEST_WEBHOOK_SECRET (from `stripe listen --print-secret`)
 * and the preview's INTEGRATIONS_ENCRYPTION_KEY. Run after `pnpm test:e2e:setup`; it only touches .wrangler/e2e.
 */
import { openDb } from "../e2e/helpers/db";
import type { TestPaymentConfig } from "../db/test-payment-config";
import { testStripeConfig, withCardMethod } from "../db/test-stripe-config";

async function main() {
  const key = process.env.STRIPE_TEST_SECRET_KEY?.trim();
  // The config is checked (test keys only) before the key is ever sent anywhere.
  testStripeConfig(process.env, "unchecked");
  const res = await fetch("https://api.stripe.com/v1/account", { headers: { authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Stripe rejected the test key (HTTP ${res.status})`);
  const account = (await res.json()) as { id: string };
  const stripe = testStripeConfig(process.env, account.id);
  const sql = openDb();
  try {
    const [row] = await sql<{ pc: string | null }[]>`select payment_config as pc from app limit 1`;
    const payments = withCardMethod(row?.pc ? (JSON.parse(row.pc) as TestPaymentConfig) : null);
    await sql`update app set payment_config = ${JSON.stringify(payments)},
      integrations_config = json_set(coalesce(integrations_config, '{}'), '$.stripe', json(${JSON.stringify(stripe)}))`;
  } finally {
    await sql.end();
  }
  console.log("e2e database connected to a Stripe test account", account.id);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
