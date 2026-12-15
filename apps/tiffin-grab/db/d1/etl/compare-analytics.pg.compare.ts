// Postgres side of compare-analytics.mts. Run only through vitest.compare.config.ts (DATABASE_URL = a restored copy, COMPARE_OUT = file).
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { buildAnalyticsScope } from "@/lib/analytics/metrics/scope";
import { CALLS, NOW, TZ, WINDOWS, argsAfterScope, modulesToRun } from "./compare-analytics-spec";

it("writes the Postgres analytics reports", async () => {
  const out = process.env.COMPARE_OUT;
  if (!out) throw new Error("COMPARE_OUT is not set");
  const results: Record<string, unknown> = {};
  for (const mod of modulesToRun()) {
    const fns = CALLS[mod]!;
    const m = await import(/* @vite-ignore */ `@/lib/analytics/${mod}.service`);
    for (const [wname, sp] of Object.entries(WINDOWS)) {
      const scope = buildAnalyticsScope(sp, "all", TZ, NOW);
      for (const fn of fns) {
        process.stderr.write(`> ${mod}.${fn}@${wname}\n`);
        try {
          results[`${mod}.${fn}@${wname}`] = await (m[fn] as (...a: unknown[]) => Promise<unknown>)(scope, ...argsAfterScope(mod, scope));
        } catch (e) {
          results[`${mod}.${fn}@${wname}`] = { __error: (e as Error).message.slice(0, 200) };
        }
      }
    }
  }
  writeFileSync(out, JSON.stringify(results, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 1));
}, 1_500_000);
