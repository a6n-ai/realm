import { defineConfig } from "drizzle-kit";

// Generate only. Migrations are applied by `wrangler d1 migrations apply` (pnpm db:migrate).
export default defineConfig({ dialect: "sqlite", schema: "./db/d1/schema/index.ts", out: "./db/d1/migrations" });
