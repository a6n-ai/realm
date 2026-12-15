// Runs the same analytics reports through the Postgres services (DATABASE_URL) or the D1 services (replayed export)
// and writes the results as JSON, so the two outputs can be diffed:
//   DATABASE_URL=<pg> tsx ... compare-analytics.mts pg <out.json>
//   tsx ... compare-analytics.mts d1 <out.json> <exportDir>
import { writeFileSync } from "node:fs";

const [mode, out, dir] = process.argv.slice(2);
if (!out || (mode !== "pg" && mode !== "d1") || (mode === "d1" && !dir)) {
  console.error("usage: compare-analytics.mts pg|d1 <out.json> [exportDir]");
  process.exit(2);
}
import { CALLS, NOW, TZ, WINDOWS, argsAfterScope, modulesToRun } from "./compare-analytics-spec";

const replay = mode === "d1" ? await (await import("./replay")).replayExport(dir!) : null;
if (replay?.failures.length) throw new Error(`replay failed: ${replay.failures[0]}`);
const { buildAnalyticsScope } = await import(mode === "d1" ? "../../../lib/analytics/metrics/scope.d1" : "../../../lib/analytics/metrics/scope");
const results: Record<string, unknown> = {};
for (const mod of modulesToRun()) {
  const fns = CALLS[mod]!;
  const m = await import(`../../../lib/analytics/${mod}.service${mode === "d1" ? ".d1" : ""}`);
  for (const [wname, sp] of Object.entries(WINDOWS)) {
    const scope = buildAnalyticsScope(sp, "all", TZ, NOW);
    for (const fn of fns) {
      const key = `${mod}.${fn}@${wname}`;
      try {
        const args = mode === "d1" ? [replay!.db, scope, ...argsAfterScope(mod, scope)] : [scope, ...argsAfterScope(mod, scope)];
        results[key] = await (m[fn] as (...a: unknown[]) => Promise<unknown>)(...args);
      } catch (e) {
        results[key] = { __error: (e as Error).message.slice(0, 200) };
      }
    }
  }
}
writeFileSync(out, JSON.stringify(results, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 1));
console.log(`${Object.keys(results).length} reports -> ${out}`);
await replay?.close();
process.exit(0);
