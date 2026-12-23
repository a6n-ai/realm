import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations("./drizzle");

export default defineConfig({
  plugins: [
    tanstackStart(),
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc", environment: "test" },
      miniflare: {
        d1Databases: ["DB"],
        bindings: { TEST_MIGRATIONS: migrations, BETTER_AUTH_SECRET: "riwaaz-test-secret-riwaaz-test-secret", BETTER_AUTH_URL: "http://localhost" },
      },
    }),
  ],
});
