import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { navigationCodeSplitting } from "@foundry/navigation/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations("./drizzle");

export default defineConfig({
  // The first request in each file cold-starts the Worker bundle; under parallel load that exceeds 20s.
  test: { testTimeout: 60_000, hookTimeout: 60_000 },
  plugins: [
    tanstackStart({ router: { codeSplittingOptions: navigationCodeSplitting } }),
    cloudflareTest({
      // env.test drops the Secrets Store bindings (bindings are not inherited), so the strings below are used.
      wrangler: { configPath: "./wrangler.jsonc", environment: "test" },
      miniflare: {
        d1Databases: ["DB"],
        r2Buckets: ["FILES"],
        kvNamespaces: ["CACHE"],
        serviceBindings: { RELAY: () => new Response("no relay in tests", { status: 503 }) },
        bindings: {
          TEST_MIGRATIONS: migrations,
          MAILER: "memory",
          BETTER_AUTH_SECRET: "gharka-test-secret-gharka-test-secret",
          BETTER_AUTH_URL: "http://app.localhost",
          PUBLIC_URL: "http://localhost",
          // Pinned, or a developer's .dev.vars test keys turn sign-up on and fail the "not available" test.
          TURNSTILE_SITE_KEY: "",
          TURNSTILE_SECRET_KEY: "",
          // A new random key each run: no key literal in the repo. Nothing may depend on its value.
          INTEGRATIONS_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"),
        },
      },
    }),
  ],
});
