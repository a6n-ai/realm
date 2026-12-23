import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations("./drizzle");

export default defineConfig({
  // The first request in each file cold-starts the Worker bundle; under parallel load that exceeds 5s.
  test: { testTimeout: 60_000, hookTimeout: 60_000 },
  plugins: [
    tanstackStart(),
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc", environment: "test" },
      miniflare: {
        d1Databases: ["DB"],
        serviceBindings: { RELAY: () => new Response("no relay in tests", { status: 503 }) },
        bindings: { TEST_MIGRATIONS: migrations, MAILER: "memory", BETTER_AUTH_SECRET: "riwaaz-test-secret-riwaaz-test-secret", BETTER_AUTH_URL: "http://app.localhost" },
      },
    }),
  ],
});
