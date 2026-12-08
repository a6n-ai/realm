/**
 * Connects the e2e database to a Stripe TEST account so the Stripe specs can run (`STRIPE_E2E=1`). Needs
 * STRIPE_TEST_SECRET_KEY, STRIPE_TEST_PUBLISHABLE_KEY, STRIPE_TEST_WEBHOOK_SECRET (from `stripe listen --print-secret`)
 * and the preview's INTEGRATIONS_ENCRYPTION_KEY. Run after `pnpm test:e2e:setup`, only on a disposable database.
 */
import { postgresOptions } from "@foundry/database";
import postgres from "postgres";
import { assertDisposableDb } from "../db/disposable-db";
import type { TestPaymentConfig } from "../db/test-payment-config";
import { testStripeConfig, withCardMethod } from "../db/test-stripe-config";

async function main() {
  const url = assertDisposableDb(process.env.DATABASE_URL);
  const key = process.env.STRIPE_TEST_SECRET_KEY?.trim();
  // The config is checked (test keys only) before the key is ever sent anywhere.
  testStripeConfig(process.env, "unchecked");
  const res = await fetch("https://api.stripe.com/v1/account", { headers: { authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Stripe rejected the test key (HTTP ${res.status})`);
  const account = (await res.json()) as { id: string };
  const stripe = testStripeConfig(process.env, account.id);
  const sql = postgres(url, { ...postgresOptions, prepare: false, max: 1 });
  try {
    const [row] = await sql<{ pc: TestPaymentConfig | null }[]>`select payment_config as pc from app limit 1`;
    await sql`update app set payment_config = ${sql.json(withCardMethod(row?.pc ?? null) as never)},
      integrations_config = jsonb_set(coalesce(integrations_config, '{}'::jsonb), '{stripe}', ${sql.json(stripe as never)})`;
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
