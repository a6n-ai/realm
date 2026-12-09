#!/usr/bin/env bash
# The Stripe specs against a Stripe TEST account: connects the (disposable) e2e database, forwards webhooks to the
# preview with `stripe listen`, runs customer/stripe.spec.ts. Run from apps/tiffin-grab after `pnpm test:e2e:setup` and
# `pnpm start:build`, with STRIPE_TEST_SECRET_KEY and STRIPE_TEST_PUBLISHABLE_KEY set. Used by CI.
set -euo pipefail
: "${STRIPE_TEST_SECRET_KEY:?}" "${STRIPE_TEST_PUBLISHABLE_KEY:?}" "${DATABASE_URL:?}"
case "$STRIPE_TEST_SECRET_KEY" in sk_test_* | rk_test_*) ;; *) echo "only Stripe test keys are allowed" >&2; exit 1 ;; esac
export STRIPE_API_KEY="$STRIPE_TEST_SECRET_KEY" # read by the CLI, so the key never appears in argv
cli() { npx --yes @stripe/cli@1.55.11 "$@"; }

STRIPE_TEST_WEBHOOK_SECRET="$(cli listen --print-secret)"
INTEGRATIONS_ENCRYPTION_KEY="$(sed -n 's/^INTEGRATIONS_ENCRYPTION_KEY=//p' .dev.vars)"
export STRIPE_TEST_WEBHOOK_SECRET INTEGRATIONS_ENCRYPTION_KEY
pnpm exec tsx scripts/seed-e2e-stripe.ts

cli listen --forward-to localhost:8788/api/webhooks/stripe >e2e/stripe-listen.log 2>&1 &
listen=$!
trap 'kill "$listen" 2>/dev/null || true' EXIT

# The main run's report is kept beside this one.
if [ -d e2e/playwright-report ]; then rm -rf e2e/playwright-report-main && mv e2e/playwright-report e2e/playwright-report-main; fi
STRIPE_E2E=1 E2E_PREVIEW=1 pnpm exec playwright test -c e2e/playwright.config.ts --project=customer e2e/customer/stripe.spec.ts
