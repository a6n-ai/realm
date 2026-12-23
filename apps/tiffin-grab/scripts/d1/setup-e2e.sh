#!/usr/bin/env bash
# Builds the local D1 the Playwright e2e runs on (E2E_D1=1): migrations, the catalog fixture, then the e2e logins,
# a menu week, the customer's plan and an add-on. Everything stays in .wrangler/e2e; nothing leaves this machine.
# Run from apps/tiffin-grab: pnpm test:e2e:setup
set -euo pipefail
DIR=.wrangler/e2e
rm -rf "$DIR"
pnpm exec wrangler d1 migrations apply DB --local --persist-to "$DIR" -c wrangler.start.jsonc
pnpm exec wrangler d1 execute DB --local --persist-to "$DIR" -c wrangler.start.jsonc --file db/d1/fixtures/e2e-catalog.sql
pnpm exec tsx --tsconfig scripts/d1/tsconfig.seed.json --require ./scripts/stub-server-only.cjs scripts/d1/seed-e2e.mts "$DIR/v3"
